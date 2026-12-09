import { decimalString } from '../utils/money.js';

function isoTimestamp(value) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function serializeProductionItem(row) {
  return {
    id: row.id,
    ingredient_id: row.ingredient_id,
    ingredient_name: row.ingredient_name,
    qty_used: decimalString(row.qty_used),
    unit: row.unit,
    cost_snapshot: decimalString(row.cost_snapshot),
  };
}

export function serializeProductionBatch(row, items = []) {
  return {
    id: row.id,
    batch_no: row.batch_no,
    product_id: row.product_id,
    product_name: row.product_name,
    recipe_id: row.recipe_id,
    recipe_version: row.recipe_version,
    target_qty: Number(row.target_qty),
    qty_good: Number(row.qty_good),
    qty_waste: Number(row.qty_waste),
    total_cost: decimalString(row.total_cost),
    status: row.status,
    notes: row.notes ?? null,
    produced_at: isoTimestamp(row.produced_at),
    business_date: row.business_date,
    posted_at: isoTimestamp(row.posted_at),
    created_at: isoTimestamp(row.created_at),
    items: items.map(serializeProductionItem),
  };
}

export function serializeProductionListItem(row) {
  return {
    id: row.id,
    batch_no: row.batch_no,
    product_name: row.product_name,
    recipe_version: row.recipe_version,
    target_qty: Number(row.target_qty),
    qty_good: Number(row.qty_good),
    qty_waste: Number(row.qty_waste),
    total_cost: decimalString(row.total_cost),
    status: row.status,
    produced_at: isoTimestamp(row.produced_at),
    business_date: row.business_date,
    item_count: Number(row.item_count ?? 0),
  };
}
