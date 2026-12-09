import { decimalString, roundRupiah } from '../utils/money.js';

function isoTimestamp(value) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function serializeRecipeItem(item) {
  return {
    id: item.id,
    ingredient_id: item.ingredient_id,
    ingredient_name: item.ingredient_name,
    qty: decimalString(item.qty_base),
    unit: item.unit,
    approved_unit_cost: decimalString(item.approved_unit_cost),
    approved_line_cost: decimalString(item.approved_line_cost),
  };
}

export function serializeRecipe(recipe, items) {
  return {
    id: recipe.id,
    product_id: recipe.product_id,
    version: recipe.version,
    status: recipe.status,
    yield_qty: decimalString(recipe.yield_qty),
    revision: recipe.revision,
    notes: recipe.notes ?? null,
    approved_at: isoTimestamp(recipe.approved_at),
    approved_by: recipe.approved_by
      ? { id: recipe.approved_by, name: recipe.approved_by_name ?? null }
      : null,
    created_at: isoTimestamp(recipe.created_at),
    items: items.map(serializeRecipeItem),
  };
}

export function serializeCostHistoryRow(row) {
  return {
    id: row.id,
    product_id: row.product_id,
    recipe_id: row.recipe_id,
    unit_cost: roundRupiah(row.unit_cost),
    status: row.status,
    source_type: row.source_type,
    reason: row.reason ?? null,
    effective_at: isoTimestamp(row.effective_at),
    approved_by: row.approved_by
      ? { id: row.approved_by, name: row.approved_by_name ?? null }
      : null,
  };
}
