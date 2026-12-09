import { randomUUID } from 'node:crypto';
import Decimal from 'decimal.js';
import { errors } from '../errors/AppError.js';
import { ErrorCodes } from '../errors/codes.js';
import {
  decreaseStockBalance,
  getStockBalance,
  incrementStockBalance,
  insertStockMovement,
} from '../repositories/inventory.js';
import {
  deleteProductionItems,
  getProductionBatchRow,
  insertProductionBatch,
  insertProductionItem,
  listProductionBatches,
  listProductionItems,
  lockIngredientsForProduction,
  lockProductForProduction,
  lockProductionBatch,
  markProductionPosted,
  updateProductionDraft,
  updateProductionItemCost,
} from '../repositories/production.js';
import { getProductBasic, getRecipeRow, listIngredientsByIds, listRecipeItems } from '../repositories/recipes.js';
import { getSettings, lockSettings } from '../repositories/settings.js';
import {
  serializeProductionBatch,
  serializeProductionListItem,
} from '../serializers/production.js';
import { writeAudit } from '../utils/audit.js';
import { businessDate } from '../utils/date.js';
import { hashPayload, runIdempotent } from '../utils/idempotency.js';
import { recipeQtyToBase } from '../utils/units.js';

function buildBatchNumber(date) {
  return `PB-${date.replaceAll('-', '')}-${randomUUID().slice(0, 8).toUpperCase()}`;
}

async function validateRecipeForProduct(queryable, recipeId, productId) {
  const recipe = await getRecipeRow(queryable, recipeId);
  if (!recipe) throw errors.notFound('Resep tidak ditemukan');
  if (recipe.product_id !== productId) {
    throw errors.invalidRequest('Resep bukan milik produk ini', [
      { field: 'recipe_id', code: 'RECIPE_PRODUCT_MISMATCH', message: 'Pilih resep produk terkait' },
    ]);
  }
  if (recipe.status !== 'APPROVED') {
    throw errors.conflict(ErrorCodes.INVALID_STATUS, 'Resep harus berstatus APPROVED');
  }
  return recipe;
}

async function buildItemsFromInput(queryable, items) {
  const seen = new Set();
  for (const item of items) {
    if (seen.has(item.ingredient_id)) {
      throw errors.invalidRequest('Bahan produksi tidak boleh duplikat', [
        { field: 'items', code: 'DUPLICATE_INGREDIENT', message: item.ingredient_id },
      ]);
    }
    seen.add(item.ingredient_id);
  }

  const ingredients = await listIngredientsByIds(
    queryable,
    items.map((item) => item.ingredient_id),
  );
  const byId = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]));

  return items.map((item) => {
    const ingredient = byId.get(item.ingredient_id);
    if (!ingredient) {
      throw errors.invalidRequest('Bahan produksi tidak ditemukan', [
        { field: 'items', code: 'INGREDIENT_NOT_FOUND', message: item.ingredient_id },
      ]);
    }
    if (!ingredient.active) {
      throw errors.unprocessable(ErrorCodes.INVALID_BUSINESS_RULE, 'Bahan produksi tidak aktif', [
        { field: 'items', code: 'INGREDIENT_INACTIVE', message: ingredient.name },
      ]);
    }
    return {
      ingredient_id: ingredient.id,
      qty_used: recipeQtyToBase(item.qty_used, item.unit, ingredient),
      unit: ingredient.base_unit,
      cost_snapshot: ingredient.unit_cost,
    };
  });
}

async function deriveItemsFromRecipe(queryable, recipe, targetQty) {
  const recipeItems = await listRecipeItems(queryable, recipe.id);
  if (recipeItems.length === 0) {
    throw errors.unprocessable(ErrorCodes.INVALID_BUSINESS_RULE, 'Resep tidak memiliki bahan');
  }

  const factor = new Decimal(targetQty).div(new Decimal(recipe.yield_qty));
  return recipeItems.map((item) => {
    if (item.ingredient_active !== true) {
      throw errors.unprocessable(ErrorCodes.INVALID_BUSINESS_RULE, 'Bahan resep tidak aktif', [
        {
          field: 'items',
          code: 'INGREDIENT_INACTIVE',
          message: item.ingredient_name,
          ingredient_id: item.ingredient_id,
        },
      ]);
    }
    return {
      ingredient_id: item.ingredient_id,
      qty_used: new Decimal(item.qty_base)
        .mul(factor)
        .toDecimalPlaces(6, Decimal.ROUND_HALF_UP)
        .toFixed(6),
      unit: item.base_unit,
      cost_snapshot: item.current_unit_cost,
    };
  });
}

async function loadProductionDetail(queryable, id) {
  const row = await getProductionBatchRow(queryable, id);
  if (!row) return null;
  const items = await listProductionItems(queryable, id);
  return serializeProductionBatch(row, items);
}

export function createProductionService({ db }) {
  return {
    async list({ query }) {
      if (query.from && query.to && query.from > query.to) {
        throw errors.invalidDate('Rentang tanggal tidak valid');
      }
      const { rows, total } = await listProductionBatches(db, {
        from: query.from,
        to: query.to,
        status: query.status,
        productId: query.product_id,
        page: query.page,
        limit: query.limit,
      });
      return { items: rows.map(serializeProductionListItem), total };
    },

    async get({ id }) {
      const batch = await loadProductionDetail(db, id);
      if (!batch) throw errors.notFound('Batch produksi tidak ditemukan');
      return batch;
    },

    async create({ profile, input, requestId }) {
      return db.withTransaction(async (tx) => {
        const product = await getProductBasic(tx, input.product_id);
        if (!product) throw errors.notFound('Produk tidak ditemukan');
        if (!product.active) {
          throw errors.unprocessable(ErrorCodes.INVALID_BUSINESS_RULE, 'Produk tidak aktif');
        }

        const recipe = await validateRecipeForProduct(tx, input.recipe_id, input.product_id);
        const items = input.items
          ? await buildItemsFromInput(tx, input.items)
          : await deriveItemsFromRecipe(tx, recipe, input.target_qty);
        const settings = await getSettings(tx);
        const producedAt = input.produced_at ? new Date(input.produced_at) : new Date();
        const date = businessDate(producedAt, settings?.timezone ?? 'Asia/Jakarta');
        const id = randomUUID();

        await insertProductionBatch(tx, {
          id,
          product_id: input.product_id,
          recipe_id: input.recipe_id,
          batch_no: buildBatchNumber(date),
          produced_at: producedAt,
          business_date: date,
          target_qty: input.target_qty,
          qty_good: input.qty_good ?? 0,
          qty_waste: input.qty_waste ?? 0,
          notes: input.notes ?? null,
          created_by: profile.id,
        });
        for (const item of items) {
          await insertProductionItem(tx, { batch_id: id, ...item });
        }

        await writeAudit(tx, {
          actorId: profile.id,
          action: 'PRODUCTION_CREATE',
          entity: 'production_batches',
          entityId: id,
          after: {
            product_id: input.product_id,
            recipe_id: input.recipe_id,
            target_qty: input.target_qty,
            item_count: items.length,
          },
          requestId,
        });

        return loadProductionDetail(tx, id);
      });
    },

    async update({ profile, id, input, requestId }) {
      return db.withTransaction(async (tx) => {
        const batch = await lockProductionBatch(tx, id);
        if (!batch) throw errors.notFound('Batch produksi tidak ditemukan');
        if (batch.status !== 'DRAFT') {
          throw errors.conflict(ErrorCodes.INVALID_STATUS, 'Hanya batch DRAFT yang dapat diubah');
        }

        let items;
        if (input.items) {
          items = await buildItemsFromInput(tx, input.items);
          await deleteProductionItems(tx, id);
          for (const item of items) {
            await insertProductionItem(tx, { batch_id: id, ...item });
          }
        }

        let date;
        let producedAt;
        if (input.produced_at) {
          const settings = await getSettings(tx);
          producedAt = new Date(input.produced_at);
          date = businessDate(producedAt, settings?.timezone ?? 'Asia/Jakarta');
        }

        await updateProductionDraft(tx, id, {
          ...(Object.hasOwn(input, 'target_qty') ? { target_qty: input.target_qty } : {}),
          ...(Object.hasOwn(input, 'qty_good') ? { qty_good: input.qty_good } : {}),
          ...(Object.hasOwn(input, 'qty_waste') ? { qty_waste: input.qty_waste } : {}),
          ...(Object.hasOwn(input, 'notes') ? { notes: input.notes } : {}),
          ...(producedAt ? { produced_at: producedAt, business_date: date } : {}),
        });

        await writeAudit(tx, {
          actorId: profile.id,
          action: 'PRODUCTION_UPDATE',
          entity: 'production_batches',
          entityId: id,
          before: { target_qty: batch.target_qty, qty_good: batch.qty_good },
          after: { ...input, item_count: items?.length },
          requestId,
        });

        return loadProductionDetail(tx, id);
      });
    },

    async post({ profile, id, idempotencyKey, requestId }) {
      const requestHash = hashPayload({ batch_id: id, operation: 'POST' });

      return db.withTransaction(async (tx) => {
        const outcome = await runIdempotent(
          tx,
          {
            operation: 'PRODUCTION_POST',
            actorId: profile.id,
            key: idempotencyKey,
            requestHash,
          },
          async () => {
            const batch = await lockProductionBatch(tx, id);
            if (!batch) throw errors.notFound('Batch produksi tidak ditemukan');
            if (batch.status === 'POSTED') return { entityId: id, status: 200 };
            if (batch.status !== 'DRAFT') {
              throw errors.conflict(ErrorCodes.INVALID_STATUS, 'Batch tidak dapat diposting');
            }

            const settings = await lockSettings(tx);
            if (settings?.inventory_mode !== 'ENABLED') {
              throw errors.unprocessable(
                ErrorCodes.INVENTORY_NOT_CONFIGURED,
                'Inventory belum diaktifkan owner',
              );
            }
            if (Number(batch.qty_good) <= 0) {
              throw errors.unprocessable(
                ErrorCodes.INVALID_BUSINESS_RULE,
                'Batch tanpa output baik memerlukan kebijakan waste yang disetujui owner',
              );
            }

            const product = await lockProductForProduction(tx, batch.product_id);
            if (!product) throw errors.notFound('Produk tidak ditemukan');
            if (product.inventory_enabled !== true) {
              throw errors.unprocessable(
                ErrorCodes.INVALID_BUSINESS_RULE,
                'Tracking stok produk belum aktif',
              );
            }

            const items = await listProductionItems(tx, id);
            if (items.length === 0) {
              throw errors.unprocessable(
                ErrorCodes.INVALID_BUSINESS_RULE,
                'Batch tidak memiliki pemakaian bahan',
              );
            }

            const ingredientIds = [...new Set(items.map((item) => item.ingredient_id))].sort();
            const ingredients = await lockIngredientsForProduction(tx, ingredientIds);
            const ingredientById = new Map(
              ingredients.map((ingredient) => [ingredient.id, ingredient]),
            );

            let totalCost = new Decimal(0);
            for (const item of items) {
              const ingredient = ingredientById.get(item.ingredient_id);
              if (!ingredient || ingredient.active !== true) {
                throw errors.unprocessable(
                  ErrorCodes.INVALID_BUSINESS_RULE,
                  `Bahan ${item.ingredient_name} tidak aktif`,
                );
              }

              const balance = await getStockBalance(tx, 'INGREDIENT', item.ingredient_id, {
                forUpdate: true,
              });
              if (!balance) {
                throw errors.unprocessable(
                  ErrorCodes.INVENTORY_NOT_CONFIGURED,
                  `Saldo ${item.ingredient_name} belum dikonfigurasi`,
                );
              }
              const available = new Decimal(balance.qty_on_hand);
              const needed = new Decimal(item.qty_used);
              if (available.lt(needed)) {
                throw errors.conflict(ErrorCodes.INSUFFICIENT_STOCK, 'Stok bahan tidak mencukupi', [
                  {
                    field: 'items',
                    code: ErrorCodes.INSUFFICIENT_STOCK,
                    message: 'Stok bahan tidak mencukupi',
                    ingredient_id: item.ingredient_id,
                    available: available.toNumber(),
                    requested: needed.toNumber(),
                  },
                ]);
              }

              totalCost = totalCost.plus(needed.mul(new Decimal(ingredient.unit_cost)));
              await updateProductionItemCost(tx, item.id, ingredient.unit_cost);
            }

            for (const item of items) {
              await insertStockMovement(tx, {
                id: randomUUID(),
                item_type: 'INGREDIENT',
                item_id: item.ingredient_id,
                qty_delta: new Decimal(item.qty_used).negated().toFixed(6),
                type: 'PRODUCTION_INPUT',
                source_type: 'PRODUCTION',
                source_id: id,
                event_key: `production-input:${id}:${item.id}`,
                actor_id: profile.id,
                reason: `Produksi ${batch.batch_no}`,
              });
              const updated = await decreaseStockBalance(
                tx,
                'INGREDIENT',
                item.ingredient_id,
                item.qty_used,
              );
              if (!updated) {
                throw errors.conflict(
                  ErrorCodes.INSUFFICIENT_STOCK,
                  'Stok bahan berubah saat posting',
                );
              }
            }

            await insertStockMovement(tx, {
              id: randomUUID(),
              item_type: 'PRODUCT',
              item_id: batch.product_id,
              qty_delta: String(batch.qty_good),
              type: 'PRODUCTION_OUTPUT',
              source_type: 'PRODUCTION',
              source_id: id,
              event_key: `production-output:${id}:${batch.product_id}`,
              actor_id: profile.id,
              reason: `Produksi ${batch.batch_no}`,
            });
            await incrementStockBalance(tx, 'PRODUCT', batch.product_id, batch.qty_good);

            const costString = totalCost.toFixed(6);
            const marked = await markProductionPosted(tx, id, costString);
            if (!marked) {
              throw errors.conflict(
                ErrorCodes.INVALID_STATUS,
                'Status batch berubah; posting tidak dapat diproses',
              );
            }

            await writeAudit(tx, {
              actorId: profile.id,
              action: 'PRODUCTION_POST',
              entity: 'production_batches',
              entityId: id,
              before: { status: 'DRAFT' },
              after: {
                status: 'POSTED',
                qty_good: batch.qty_good,
                qty_waste: batch.qty_waste,
                total_cost: costString,
              },
              requestId,
            });

            return { entityId: id, status: 200 };
          },
        );

        return loadProductionDetail(tx, outcome.entityId);
      });
    },
  };
}
