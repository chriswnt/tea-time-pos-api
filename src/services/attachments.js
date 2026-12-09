import { randomUUID } from 'node:crypto';
import { errors } from '../errors/AppError.js';
import {
  getAttachmentRow,
  insertAttachment,
  ownerEntityExists,
} from '../repositories/attachments.js';
import { serializeAttachment } from '../serializers/attachment.js';
import { writeAudit } from '../utils/audit.js';
import { validateUpload } from '../utils/fileSignature.js';

const ENTITY_TABLES = Object.freeze({
  EXPENSE: 'expenses',
  PURCHASE: 'purchases',
  PRODUCTION: 'production_batches',
  CAPITAL_CONTRIBUTION: 'capital_contributions',
  SALE: 'sales',
});

const FINANCE_ENTITIES = new Set([
  'EXPENSE',
  'PURCHASE',
  'CAPITAL_CONTRIBUTION',
  'SALE',
]);

const SIGNED_URL_TTL_SECONDS = 300;

export function createAttachmentsService({ db, storage }) {
  return {
    async upload({ profile, input, file, requestId }) {
      const validation = validateUpload(file);
      if (!validation.ok) {
        throw errors.invalidRequest(validation.message, [
          { field: 'file', code: 'INVALID_FILE', message: validation.message },
        ]);
      }

      if (profile.role === 'FINANCE' && !FINANCE_ENTITIES.has(input.owner_entity)) {
        throw errors.forbidden('Finance tidak memiliki akses ke entitas ini');
      }

      const table = ENTITY_TABLES[input.owner_entity];
      const exists = await ownerEntityExists(db, table, input.owner_id);
      if (!exists) {
        throw errors.notFound('Entitas pemilik attachment tidak ditemukan');
      }

      if (!storage?.configured) {
        throw errors.serviceUnavailable('Storage belum dikonfigurasi');
      }

      const id = randomUUID();
      const storagePath = `attachments/${input.owner_entity.toLowerCase()}/${input.owner_id}/${id}.${validation.extension}`;
      await storage.upload(storagePath, file.buffer, validation.mimeType);

      try {
        return await db.withTransaction(async (tx) => {
          await insertAttachment(tx, {
            id,
            owner_entity: input.owner_entity,
            owner_id: input.owner_id,
            storage_path: storagePath,
            mime_type: validation.mimeType,
            size_bytes: file.size,
            created_by: profile.id,
          });

          await writeAudit(tx, {
            actorId: profile.id,
            action: 'ATTACHMENT_UPLOAD',
            entity: 'attachments',
            entityId: id,
            after: {
              owner_entity: input.owner_entity,
              owner_id: input.owner_id,
              mime_type: validation.mimeType,
              size_bytes: file.size,
            },
            requestId,
          });

          const row = await getAttachmentRow(tx, id);
          return serializeAttachment(row);
        });
      } catch (error) {
        await storage.remove(storagePath).catch(() => {});
        throw error;
      }
    },

    async signedUrl({ profile, id }) {
      const row = await getAttachmentRow(db, id);
      if (!row) throw errors.notFound('Attachment tidak ditemukan');

      if (profile.role === 'FINANCE' && !FINANCE_ENTITIES.has(row.owner_entity)) {
        throw errors.forbidden('Finance tidak memiliki akses ke entitas ini');
      }

      if (!storage?.configured) {
        throw errors.serviceUnavailable('Storage belum dikonfigurasi');
      }

      const url = await storage.createSignedUrl(
        row.storage_path,
        SIGNED_URL_TTL_SECONDS,
      );

      return {
        url,
        expires_in: SIGNED_URL_TTL_SECONDS,
        owner_entity: row.owner_entity,
        owner_id: row.owner_id,
        mime_type: row.mime_type,
        size_bytes: Number(row.size_bytes),
      };
    },
  };
}
