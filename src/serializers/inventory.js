import { decimalString } from '../utils/money.js';

function isoTimestamp(value) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function serializeInventoryRow(row, { inventoryMode, isCashier = false }) {
  let trackingStatus;
  if (row.tracking_enabled !== true) trackingStatus = 'UNTRACKED';
  else if (inventoryMode !== 'ENABLED') trackingStatus = 'DISABLED';
  else trackingStatus = row.configured ? 'TRACKED' : 'UNCONFIGURED';

  const qty =
    trackingStatus === 'TRACKED' ? Number(row.qty_on_hand) : null;
  const availability = trackingStatus === 'TRACKED' ? qty > 0 : null;

  if (isCashier) {
    return {
      id: row.id,
      item_type: row.item_type,
      name: row.name,
      tracking_status: trackingStatus,
      availability,
    };
  }

  const lowStock =
    row.item_type === 'INGREDIENT' &&
    trackingStatus === 'TRACKED' &&
    row.low_stock_threshold !== null
      ? qty <= Number(row.low_stock_threshold)
      : null;

  return {
    id: row.id,
    item_type: row.item_type,
    name: row.name,
    unit: row.unit,
    qty_on_hand: qty,
    tracking_status: trackingStatus,
    availability,
    low_stock: lowStock,
    low_stock_threshold: decimalString(row.low_stock_threshold),
    is_active: row.active,
  };
}

export function serializeStockMovement(row) {
  return {
    id: row.id,
    item_type: row.item_type,
    item_id: row.ingredient_id ?? row.product_id,
    item_name: row.item_name,
    qty_delta: decimalString(row.qty_delta),
    type: row.type,
    source_type: row.source_type,
    source_id: row.source_id ?? null,
    event_at: isoTimestamp(row.event_at),
    reason: row.reason ?? null,
    actor: row.actor_id ? { id: row.actor_id, name: row.actor_name ?? null } : null,
  };
}
