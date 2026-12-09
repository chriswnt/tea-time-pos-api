import { toSafeRupiah, decimalString } from '../utils/money.js';

export function serializeIngredient(row) {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    base_unit: row.base_unit,
    purchase_price: toSafeRupiah(row.purchase_price),
    package_qty: decimalString(row.package_qty),
    package_unit: row.package_unit,
    conversion_factor: decimalString(row.conversion_factor),
    unit_cost: decimalString(row.unit_cost),
    low_stock_threshold: decimalString(row.low_stock_threshold),
    is_free: row.is_free,
    is_active: row.active,
    cost_status:
      row.is_free === true && Number(row.purchase_price) === 0 ? 'FREE' : 'CALCULATED',
  };
}
