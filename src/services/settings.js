import { errors } from '../errors/AppError.js';
import { ErrorCodes } from '../errors/codes.js';
import {
  getSettings,
  lockSettingsForUpdate,
  updateSettings,
} from '../repositories/settings.js';
import { serializeSettings } from '../serializers/settings.js';
import { writeAudit } from '../utils/audit.js';

export function createSettingsService({ db }) {
  return {
    async get({ profile }) {
      const row = await getSettings(db);
      if (!row) throw errors.serviceUnavailable('Konfigurasi bisnis belum tersedia');
      return serializeSettings(row, { full: profile.role === 'OWNER' });
    },

    async update({ profile, input, requestId }) {
      return db.withTransaction(async (tx) => {
        const existing = await lockSettingsForUpdate(tx);
        if (!existing) throw errors.serviceUnavailable('Konfigurasi bisnis belum tersedia');

        if (
          input.expected_revision !== undefined &&
          Number(existing.revision) !== input.expected_revision
        ) {
          throw errors.conflict(
            ErrorCodes.VERSION_CONFLICT,
            'Pengaturan telah berubah sejak dibaca',
            [
              {
                field: 'expected_revision',
                code: 'VERSION_CONFLICT',
                message: 'Revision tidak cocok',
                current_revision: Number(existing.revision),
              },
            ],
          );
        }

        const { expected_revision: _expectedRevision, ...changes } = input;
        await updateSettings(tx, changes);

        await writeAudit(tx, {
          actorId: profile.id,
          action: 'SETTINGS_UPDATE',
          entity: 'business_settings',
          entityId: null,
          before: serializeSettings(existing, { full: true }),
          after: changes,
          requestId,
        });

        return serializeSettings(await getSettings(tx), { full: true });
      });
    },
  };
}
