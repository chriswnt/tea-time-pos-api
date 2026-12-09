import { randomUUID } from 'node:crypto';
import { errors } from '../errors/AppError.js';
import { ErrorCodes } from '../errors/codes.js';
import {
  deleteRecipeItems,
  getActiveCost,
  getProductBasic,
  getRecipeRow,
  insertCostHistory,
  insertRecipe,
  insertRecipeItems,
  listCostHistory,
  listIngredientsByIds,
  listRecipeIngredientIds,
  listRecipeItems,
  listRecipeItemsForRecipes,
  listRecipeRows,
  lockIngredientsByIds,
  lockProductRow,
  lockRecipeRow,
  markRecipeApproved,
  nextRecipeVersion,
  supersedeActiveCost,
  supersedeApprovedRecipes,
  updateApprovedItemCosts,
  updateRecipeDraft,
} from '../repositories/recipes.js';
import { serializeCostHistoryRow, serializeRecipe } from '../serializers/recipe.js';
import { writeAudit } from '../utils/audit.js';
import { roundRupiah } from '../utils/money.js';
import { recipeQtyToBase } from '../utils/units.js';
import { calculateRecipeCost, serializeCalculation } from './recipeCosting.js';

function ensureUniqueIngredients(items) {
  const seen = new Set();
  for (const item of items) {
    if (seen.has(item.ingredient_id)) {
      throw errors.invalidRequest('Bahan resep tidak boleh duplikat', [
        {
          field: 'items',
          code: 'DUPLICATE_INGREDIENT',
          message: `Bahan ${item.ingredient_id} muncul lebih dari sekali`,
        },
      ]);
    }
    seen.add(item.ingredient_id);
  }
}

async function buildBaseItems(queryable, items, { requireActive = true } = {}) {
  ensureUniqueIngredients(items);
  const ingredients = await listIngredientsByIds(
    queryable,
    items.map((item) => item.ingredient_id),
  );
  const byId = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]));

  return items.map((item) => {
    const ingredient = byId.get(item.ingredient_id);
    if (!ingredient) {
      throw errors.invalidRequest('Bahan resep tidak ditemukan', [
        {
          field: 'items',
          code: 'INGREDIENT_NOT_FOUND',
          message: `Bahan ${item.ingredient_id} tidak ditemukan`,
        },
      ]);
    }
    if (requireActive && !ingredient.active) {
      throw errors.unprocessable(ErrorCodes.INCOMPLETE_COST, 'Bahan resep tidak aktif', [
        {
          field: 'items',
          code: 'INGREDIENT_INACTIVE',
          message: `Bahan ${ingredient.name} tidak aktif`,
          ingredient_id: ingredient.id,
        },
      ]);
    }

    return {
      ingredient_id: ingredient.id,
      qty_base: recipeQtyToBase(item.qty, item.unit, ingredient),
      unit: item.unit,
    };
  });
}

async function loadRecipeDetail(queryable, id) {
  const recipe = await getRecipeRow(queryable, id);
  if (!recipe) return null;
  const items = await listRecipeItems(queryable, id);
  return { recipe, items };
}

export function createRecipesService({ db }) {
  return {
    async listForProduct({ productId }) {
      const product = await getProductBasic(db, productId);
      if (!product) throw errors.notFound('Produk tidak ditemukan');

      const recipes = await listRecipeRows(db, productId);
      const items = await listRecipeItemsForRecipes(
        db,
        recipes.map((recipe) => recipe.id),
      );
      const itemsByRecipe = new Map();
      for (const item of items) {
        const list = itemsByRecipe.get(item.recipe_id) ?? [];
        list.push(item);
        itemsByRecipe.set(item.recipe_id, list);
      }

      const activeCost = await getActiveCost(db, productId);
      return {
        productId,
        activeHpp: activeCost ? roundRupiah(activeCost.unit_cost) : null,
        recipes: recipes.map((recipe) =>
          serializeRecipe(recipe, itemsByRecipe.get(recipe.id) ?? []),
        ),
      };
    },

    async create({ profile, productId, input, requestId }) {
      return db.withTransaction(async (tx) => {
        const product = await lockProductRow(tx, productId);
        if (!product) throw errors.notFound('Produk tidak ditemukan');

        const baseItems = await buildBaseItems(tx, input.items);
        const version = await nextRecipeVersion(tx, productId);
        const id = randomUUID();

        await insertRecipe(tx, {
          id,
          product_id: productId,
          version,
          yield_qty: input.yield_qty,
          notes: input.notes ?? null,
          created_by: profile.id,
        });
        await insertRecipeItems(tx, id, baseItems);

        await writeAudit(tx, {
          actorId: profile.id,
          action: 'RECIPE_CREATE',
          entity: 'recipes',
          entityId: id,
          after: { id, product_id: productId, version, yield_qty: input.yield_qty },
          requestId,
        });

        const detail = await loadRecipeDetail(tx, id);
        return serializeRecipe(detail.recipe, detail.items);
      });
    },

    async update({ profile, id, input, requestId }) {
      return db.withTransaction(async (tx) => {
        const existing = await lockRecipeRow(tx, id);
        if (!existing) throw errors.notFound('Resep tidak ditemukan');
        if (existing.status !== 'DRAFT') {
          throw errors.conflict(
            ErrorCodes.INVALID_STATUS,
            'Hanya resep DRAFT yang dapat diubah',
            [{ field: 'status', code: 'INVALID_STATUS', message: existing.status }],
          );
        }

        if (input.items) {
          const baseItems = await buildBaseItems(tx, input.items);
          await deleteRecipeItems(tx, id);
          await insertRecipeItems(tx, id, baseItems);
        }

        await updateRecipeDraft(tx, id, {
          ...(Object.hasOwn(input, 'yield_qty') ? { yield_qty: input.yield_qty } : {}),
          ...(Object.hasOwn(input, 'notes') ? { notes: input.notes } : {}),
        });

        await writeAudit(tx, {
          actorId: profile.id,
          action: 'RECIPE_UPDATE',
          entity: 'recipes',
          entityId: id,
          before: { revision: existing.revision, yield_qty: existing.yield_qty },
          after: input,
          requestId,
        });

        const detail = await loadRecipeDetail(tx, id);
        return serializeRecipe(detail.recipe, detail.items);
      });
    },

    async calculate({ id }) {
      const recipe = await getRecipeRow(db, id);
      if (!recipe) throw errors.notFound('Resep tidak ditemukan');
      if (recipe.status !== 'DRAFT') {
        throw errors.conflict(
          ErrorCodes.INVALID_STATUS,
          'Kalkulasi hanya tersedia untuk resep DRAFT',
          [{ field: 'status', code: 'INVALID_STATUS', message: recipe.status }],
        );
      }

      const items = await listRecipeItems(db, id);
      const calculation = calculateRecipeCost(recipe, items);
      return serializeCalculation(recipe, calculation);
    },

    async approve({ profile, id, input, requestId }) {
      return db.withTransaction(async (tx) => {
        const recipe = await lockRecipeRow(tx, id);
        if (!recipe) throw errors.notFound('Resep tidak ditemukan');
        if (recipe.status !== 'DRAFT') {
          throw errors.conflict(
            ErrorCodes.INVALID_STATUS,
            'Hanya resep DRAFT yang dapat di-approve',
            [{ field: 'status', code: 'INVALID_STATUS', message: recipe.status }],
          );
        }
        if (Number(recipe.revision) !== input.expected_revision) {
          throw errors.conflict(
            ErrorCodes.VERSION_CONFLICT,
            'Resep telah berubah sejak review terakhir',
            [
              {
                field: 'expected_revision',
                code: 'VERSION_CONFLICT',
                message: 'Revision tidak cocok',
                current_revision: Number(recipe.revision),
              },
            ],
          );
        }

        const product = await lockProductRow(tx, recipe.product_id);
        if (!product) throw errors.notFound('Produk tidak ditemukan');

        const ingredientIds = await listRecipeIngredientIds(tx, id);
        await lockIngredientsByIds(tx, ingredientIds);

        const items = await listRecipeItems(tx, id);
        const calculation = calculateRecipeCost(recipe, items);

        if (!calculation.canApprove) {
          throw errors.unprocessable(
            ErrorCodes.INCOMPLETE_COST,
            'Resep belum dapat di-approve',
            calculation.issues.map((issue) => ({
              field: 'items',
              code: issue.code,
              message: issue.message,
              ingredient_id: issue.ingredient_id,
            })),
          );
        }

        if (
          input.expected_fingerprint &&
          input.expected_fingerprint !== calculation.calculationFingerprint
        ) {
          throw errors.conflict(
            ErrorCodes.VERSION_CONFLICT,
            'Biaya bahan berubah sejak kalkulasi terakhir',
            [
              {
                field: 'expected_fingerprint',
                code: 'VERSION_CONFLICT',
                message: 'Fingerprint kalkulasi tidak cocok',
                current_fingerprint: calculation.calculationFingerprint,
              },
            ],
          );
        }

        if (
          input.proposed_hpp !== undefined &&
          input.proposed_hpp !== calculation.proposedHpp
        ) {
          throw errors.conflict(
            ErrorCodes.VERSION_CONFLICT,
            'HPP yang disetujui tidak sesuai kalkulasi saat ini',
            [
              {
                field: 'proposed_hpp',
                code: 'VERSION_CONFLICT',
                message: 'HPP berubah',
                current_hpp: calculation.proposedHpp,
              },
            ],
          );
        }

        const previousCost = await getActiveCost(tx, recipe.product_id);

        await supersedeApprovedRecipes(tx, recipe.product_id, recipe.id);
        await updateApprovedItemCosts(tx, recipe.id, calculation.lines);
        await markRecipeApproved(tx, recipe.id, profile.id);

        await supersedeActiveCost(tx, recipe.product_id);
        const costVersionId = randomUUID();
        await insertCostHistory(tx, {
          id: costVersionId,
          product_id: recipe.product_id,
          recipe_id: recipe.id,
          unit_cost: String(calculation.proposedHpp),
          approved_by: profile.id,
          reason: input.reason ?? `Approval resep versi ${recipe.version}`,
        });

        await writeAudit(tx, {
          actorId: profile.id,
          action: 'HPP_APPROVED',
          entity: 'products',
          entityId: recipe.product_id,
          before: previousCost
            ? { cost_version_id: previousCost.id, unit_cost: previousCost.unit_cost }
            : null,
          after: {
            recipe_id: recipe.id,
            recipe_version: recipe.version,
            cost_version_id: costVersionId,
            active_hpp: calculation.proposedHpp,
          },
          reason: input.reason,
          requestId,
        });

        const detail = await loadRecipeDetail(tx, recipe.id);
        return {
          recipe: serializeRecipe(
            { ...detail.recipe, approved_by_name: profile.name },
            detail.items,
          ),
          active_hpp: calculation.proposedHpp,
          cost_version_id: costVersionId,
        };
      });
    },

    async costHistory({ productId }) {
      const product = await getProductBasic(db, productId);
      if (!product) throw errors.notFound('Produk tidak ditemukan');

      const rows = await listCostHistory(db, productId);
      const active = rows.find((row) => row.status === 'ACTIVE');
      return {
        productId,
        activeHpp: active ? roundRupiah(active.unit_cost) : null,
        history: rows.map(serializeCostHistoryRow),
      };
    },
  };
}
