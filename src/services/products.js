import { randomUUID } from 'node:crypto';
import { hasPermission } from '../auth/permissions.js';
import { errors } from '../errors/AppError.js';
import {
  countProductReferences,
  deleteProductRow,
  getProductRow,
  insertProduct,
  listProducts,
  lockProductRow,
  setProductActive,
  updateProductRow,
} from '../repositories/products.js';
import { serializeProduct } from '../serializers/product.js';
import { writeAudit } from '../utils/audit.js';

function canViewCost(profile) {
  return hasPermission(profile, 'recipes:read');
}

export function createProductsService({ db }) {
  return {
    async list({ profile, query }) {
      const includeCost = canViewCost(profile);
      const {
        rows,
        total,
      } = await listProducts(db, {
        q: query.q,
        isActive: query.is_active,
        forceActive: profile.role === 'CASHIER',
        page: query.page,
        limit: query.limit,
      });

      return {
        items: rows.map((row) => serializeProduct(row, { includeCost })),
        total,
      };
    },

    async get({ profile, id }) {
      const row = await getProductRow(db, id, {
        includeInactive: profile.role !== 'CASHIER',
      });
      if (!row) {
        throw errors.notFound('Produk tidak ditemukan');
      }
      return serializeProduct(row, { includeCost: canViewCost(profile) });
    },

    async create({ profile, input, requestId }) {
      return db.withTransaction(async (tx) => {
        const id = randomUUID();
        await insertProduct(tx, {
          id,
          sku: input.sku ?? null,
          name: input.name,
          size_ml: input.size_ml ?? null,
          price: input.selling_price,
          description: input.description ?? null,
          image_path: input.image_url ?? null,
          active: input.is_active ?? true,
          inventory_enabled: input.inventory_enabled ?? false,
          created_by: profile.id,
        });

        await writeAudit(tx, {
          actorId: profile.id,
          action: 'PRODUCT_CREATE',
          entity: 'products',
          entityId: id,
          after: { id, ...input },
          requestId,
        });

        const row = await getProductRow(tx, id);
        return serializeProduct(row, { includeCost: canViewCost(profile) });
      });
    },

    async update({ profile, id, input, requestId }) {
      return db.withTransaction(async (tx) => {
        const existing = await lockProductRow(tx, id);
        if (!existing) {
          throw errors.notFound('Produk tidak ditemukan');
        }

        await updateProductRow(tx, id, input);
        const row = await getProductRow(tx, id);
        await writeAudit(tx, {
          actorId: profile.id,
          action: 'PRODUCT_UPDATE',
          entity: 'products',
          entityId: id,
          before: { active: existing.active },
          after: input,
          requestId,
        });

        return serializeProduct(row, { includeCost: canViewCost(profile) });
      });
    },

    async remove({ profile, id, requestId }) {
      return db.withTransaction(async (tx) => {
        const existing = await lockProductRow(tx, id);
        if (!existing) {
          throw errors.notFound('Produk tidak ditemukan');
        }

        const references = await countProductReferences(tx, id);
        const referenced = Object.values(references).some((count) => count > 0);

        if (referenced) {
          await setProductActive(tx, id, false);
          await writeAudit(tx, {
            actorId: profile.id,
            action: 'PRODUCT_DEACTIVATE',
            entity: 'products',
            entityId: id,
            before: { active: existing.active },
            after: { active: false },
            reason: 'Produk direferensikan histori',
            requestId,
          });
          return { id, action: 'DEACTIVATED' };
        }

        await deleteProductRow(tx, id);
        await writeAudit(tx, {
          actorId: profile.id,
          action: 'PRODUCT_DELETE',
          entity: 'products',
          entityId: id,
          before: { active: existing.active },
          requestId,
        });
        return { id, action: 'DELETED' };
      });
    },
  };
}
