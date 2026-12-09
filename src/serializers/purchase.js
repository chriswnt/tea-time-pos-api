import { decimalString } from '../utils/money.js';

function isoTimestamp(value) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function serializePurchaseItem(row) {
  return {
    id: row.id,
    ingredient_id: row.ingredient_id,
    ingredient_name: row.ingredient_name,
    qty: decimalString(row.qty),
    unit: row.unit,
    qty_base: decimalString(row.qty_base),
    unit_price: Number(row.unit_price),
    line_total: Number(row.line_total),
  };
}

export function serializePurchasePayment(row) {
  return {
    id: row.id,
    amount: Number(row.amount),
    date: row.payment_date,
    account_id: row.account_id ?? null,
    reference: row.reference ?? null,
    status: row.status,
  };
}

export function serializePurchase(row, { items = [], payments = [] } = {}) {
  return {
    id: row.id,
    number: row.number,
    supplier: row.supplier,
    purchase_date: row.purchase_date,
    total: Number(row.total),
    receipt_status: row.receipt_status,
    payment_status: row.payment_status,
    notes: row.notes ?? null,
    received_at: isoTimestamp(row.received_at),
    created_at: isoTimestamp(row.created_at),
    items: items.map(serializePurchaseItem),
    payments: payments.map(serializePurchasePayment),
  };
}

export function serializePurchaseListItem(row) {
  return {
    id: row.id,
    number: row.number,
    supplier: row.supplier,
    purchase_date: row.purchase_date,
    total: Number(row.total),
    receipt_status: row.receipt_status,
    payment_status: row.payment_status,
    item_count: Number(row.item_count ?? 0),
    created_at: isoTimestamp(row.created_at),
  };
}
