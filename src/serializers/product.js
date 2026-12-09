import { toSafeRupiah, roundRupiah } from '../utils/money.js';

function serializeAvailability(row) {
  const tracked = row.inventory_mode === 'ENABLED' && row.inventory_enabled === true;
  if (!tracked) {
    return {
      tracked: false,
      configured: false,
      qty_on_hand: null,
      available: null,
    };
  }

  const configured = row.qty_on_hand !== null && row.qty_on_hand !== undefined;
  if (!configured) {
    return {
      tracked: true,
      configured: false,
      qty_on_hand: null,
      available: null,
    };
  }

  const qty = Number(row.qty_on_hand);
  return {
    tracked: true,
    configured: true,
    qty_on_hand: qty,
    available: qty > 0,
  };
}

export function serializeProduct(row, { includeCost = false } = {}) {
  const dto = {
    id: row.id,
    name: row.name,
    sku: row.sku,
    selling_price: toSafeRupiah(row.price),
    size_ml: row.size_ml,
    image_url: row.image_path ?? null,
    description: row.description ?? null,
    is_active: row.active,
    inventory_enabled: row.inventory_enabled,
    availability: serializeAvailability(row),
  };

  if (includeCost) {
    dto.active_hpp =
      row.active_unit_cost === null || row.active_unit_cost === undefined
        ? null
        : roundRupiah(row.active_unit_cost);
  }

  return dto;
}
