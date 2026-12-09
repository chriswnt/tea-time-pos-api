import Decimal from 'decimal.js';
import { roundRupiah, toSafeRupiah } from '../utils/money.js';

function isoTimestamp(value) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function serializeItem(item, includeCost) {
  const dto = {
    id: item.id,
    product_id: item.product_id,
    product_name: item.product_name_snapshot,
    qty: Number(item.qty),
    unit_price: toSafeRupiah(item.unit_price),
    discount: toSafeRupiah(item.discount),
    line_total: toSafeRupiah(item.line_total),
  };

  if (includeCost) {
    dto.unit_cost = item.unit_cost === null ? null : roundRupiah(item.unit_cost);
    dto.cost_version_id = item.cost_version_id ?? null;
  }

  return dto;
}

export function serializeSale(sale, items, { includeCost = false } = {}) {
  const dto = {
    id: sale.id,
    invoice_no: sale.invoice_no,
    business_date: sale.business_date,
    occurred_at: isoTimestamp(sale.occurred_at),
    cashier: { id: sale.cashier_id, name: sale.cashier_name },
    status: sale.status,
    items: items.map((item) => serializeItem(item, includeCost)),
    subtotal: toSafeRupiah(sale.subtotal),
    discount_total: toSafeRupiah(sale.discount_total),
    total: toSafeRupiah(sale.total),
    payment_method: sale.payment_method,
    amount_received:
      sale.amount_received === null || sale.amount_received === undefined
        ? null
        : toSafeRupiah(sale.amount_received),
    change:
      sale.change_amount === null || sale.change_amount === undefined
        ? null
        : toSafeRupiah(sale.change_amount),
    ktm: sale.ktm,
  };

  if (includeCost) {
    const missingCost = items.some((item) => item.unit_cost === null);
    if (missingCost) {
      dto.total_hpp = null;
      dto.gross_profit = null;
    } else {
      const totalHpp = items
        .reduce(
          (sum, item) => sum.plus(new Decimal(item.qty).mul(new Decimal(item.unit_cost))),
          new Decimal(0),
        )
        .toFixed(6);
      dto.total_hpp = roundRupiah(totalHpp);
      dto.gross_profit = toSafeRupiah(sale.total) - dto.total_hpp;
    }
  }

  return dto;
}

export function serializeSaleListRow(row, { includeCost = false } = {}) {
  const dto = {
    id: row.id,
    invoice_no: row.invoice_no,
    business_date: row.business_date,
    occurred_at: isoTimestamp(row.occurred_at),
    cashier: { id: row.cashier_id, name: row.cashier_name },
    status: row.status,
    item_count: Number(row.item_count ?? 0),
    qty_total: Number(row.qty_total ?? 0),
    subtotal: toSafeRupiah(row.subtotal),
    discount_total: toSafeRupiah(row.discount_total),
    total: toSafeRupiah(row.total),
    payment_method: row.payment_method,
    ktm: row.ktm,
  };

  if (includeCost) {
    const missing = Number(row.missing_cost_count ?? 0);
    if (missing > 0 || row.total_hpp_raw === null || row.total_hpp_raw === undefined) {
      dto.total_hpp = null;
      dto.gross_profit = null;
    } else {
      dto.total_hpp = roundRupiah(row.total_hpp_raw);
      dto.gross_profit = dto.total - dto.total_hpp;
    }
  }

  return dto;
}

export function serializeSaleVoid(row) {
  if (!row) return null;
  let returnDetails = row.return_details;
  if (typeof returnDetails === 'string') {
    try {
      returnDetails = JSON.parse(returnDetails);
    } catch {
      returnDetails = [];
    }
  }
  return {
    id: row.id,
    sale_id: row.sale_id,
    reason: row.reason,
    return_details: Array.isArray(returnDetails) ? returnDetails : [],
    refund_amount: toSafeRupiah(row.refund_amount ?? 0),
    refund_account_id: row.refund_account_id ?? null,
    reversed_at: isoTimestamp(row.reversed_at),
    business_date: row.business_date,
  };
}
