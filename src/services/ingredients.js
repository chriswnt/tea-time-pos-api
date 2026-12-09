import { randomUUID } from 'node:crypto';
import { errors } from '../errors/AppError.js';
import { ErrorCodes } from '../errors/codes.js';
import {
  countIngredientReferences,
  deleteIngredientRow,
  getIngredientRow,
  insertIngredient,
  listIngredients,
  lockIngredientRow,
  setIngredientActive,
  updateIngredientRow,
} from '../repositories/ingredients.js';
import { serializeIngredient } from '../serializers/ingredient.js';
import { writeAudit } from '../utils/audit.js';
import { computeUnitCost } from '../utils/units.js';

function incompleteCostError() {
  return errors.unprocessable(
    ErrorCodes.INCOMPLETE_COST,
    'Harga bahan 0 hanya diizinkan bila bahan ditandai is_free secara sengaja',
  );
}

export function createIngredientsService({ db }) {
  return {
    async list({ query }) {
      const { rows, total } = await listIngredients(db, query);
      return { items: rows.map(serializeIngredient), total };
    },

    async get({ id }) {
      const row = await getIngredientRow(db, id);
      if (!row) throw errors.notFound('Bahan tidak ditemukan');
      return serializeIngredient(row);
    },

    async create({ profile, input, requestId }) {
      if (input.purchase_price === 0 && input.is_free !== true) {
        throw incompleteCostError();
      }

      return db.withTransaction(async (tx) => {
        const id = randomUUID();
        const { unitCost } = computeUnitCost({
          purchasePrice: input.purchase_price,
          packageQty: input.package_qty,
          packageUnit: input.package_unit,
          baseUnit: input.base_unit,
          conversionFactor: input.conversion_factor ?? null,
        });

        await insertIngredient(tx, {
          id,
          name: input.name,
          type: input.type,
          base_unit: input.base_unit,
          purchase_price: input.purchase_price,
          package_qty: input.package_qty,
          package_unit: input.package_unit,
          conversion_factor: input.conversion_factor ?? null,
          unit_cost: unitCost,
          low_stock_threshold: input.low_stock_threshold ?? null,
          is_free: input.is_free ?? false,
          active: input.is_active ?? true,
          created_by: profile.id,
        });

        await writeAudit(tx, {
          actorId: profile.id,
          action: 'INGREDIENT_CREATE',
          entity: 'ingredients',
          entityId: id,
          after: { id, ...input, unit_cost: unitCost },
          requestId,
        });

        return serializeIngredient(await getIngredientRow(tx, id));
      });
    },

    async update({ profile, id, input, requestId }) {
      return db.withTransaction(async (tx) => {
        const existing = await lockIngredientRow(tx, id);
        if (!existing) throw errors.notFound('Bahan tidak ditemukan');

        const baseUnit = input.base_unit ?? existing.base_unit;
        if (input.base_unit && input.base_unit !== existing.base_unit) {
          const references = await countIngredientReferences(tx, id);
          const used =
            references.recipe_items +
            references.stock_movements +
            references.purchase_items +
            references.production_items;
          if (used > 0) {
            throw errors.conflict(
              ErrorCodes.REFERENCE_CONFLICT,
              'Satuan dasar tidak dapat diubah karena bahan sudah dipakai histori',
            );
          }
        }

        const purchasePrice = input.purchase_price ?? Number(existing.purchase_price);
        const isFree = input.is_free ?? existing.is_free;
        if (purchasePrice === 0 && isFree !== true) {
          throw incompleteCostError();
        }

        const conversionFactor = Object.hasOwn(input, 'conversion_factor')
          ? input.conversion_factor
          : existing.conversion_factor;

        const { unitCost } = computeUnitCost({
          purchasePrice,
          packageQty: input.package_qty ?? existing.package_qty,
          packageUnit: input.package_unit ?? existing.package_unit,
          baseUnit,
          conversionFactor,
        });

        await updateIngredientRow(tx, id, { ...input, unit_cost: unitCost });
        await writeAudit(tx, {
          actorId: profile.id,
          action: 'INGREDIENT_UPDATE',
          entity: 'ingredients',
          entityId: id,
          before: {
            purchase_price: existing.purchase_price,
            package_qty: existing.package_qty,
            package_unit: existing.package_unit,
            unit_cost: existing.unit_cost,
          },
          after: { ...input, unit_cost: unitCost },
          requestId,
        });

        return serializeIngredient(await getIngredientRow(tx, id));
      });
    },

    async remove({ profile, id, requestId }) {
      return db.withTransaction(async (tx) => {
        const existing = await lockIngredientRow(tx, id);
        if (!existing) throw errors.notFound('Bahan tidak ditemukan');

        const references = await countIngredientReferences(tx, id);
        const referenced = Object.values(references).some((count) => count > 0);

        if (referenced) {
          await setIngredientActive(tx, id, false);
          await writeAudit(tx, {
            actorId: profile.id,
            action: 'INGREDIENT_DEACTIVATE',
            entity: 'ingredients',
            entityId: id,
            before: { active: existing.active },
            after: { active: false },
            reason: 'Bahan direferensikan histori',
            requestId,
          });
          return { id, action: 'DEACTIVATED' };
        }

        await deleteIngredientRow(tx, id);
        await writeAudit(tx, {
          actorId: profile.id,
          action: 'INGREDIENT_DELETE',
          entity: 'ingredients',
          entityId: id,
          before: { name: existing.name },
          requestId,
        });
        return { id, action: 'DELETED' };
      });
    },
  };
}
