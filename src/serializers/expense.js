function isoTimestamp(value) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function serializeExpenseCategory(row) {
  return {
    id: row.id,
    name: row.name,
    accounting_type: row.accounting_type,
    is_active: row.active,
  };
}

export function serializeExpense(row) {
  return {
    id: row.id,
    category_id: row.category_id,
    category_name: row.category_name,
    category_accounting_type: row.category_accounting_type,
    description: row.description,
    amount: Number(row.amount),
    date: row.date,
    account_id: row.account_id ?? null,
    status: row.status,
    notes: row.notes ?? null,
    posted_at: isoTimestamp(row.posted_at),
    reversed_at: isoTimestamp(row.reversed_at),
    reversal_date: row.reversal_date ?? null,
    reversal_reason: row.reversal_reason ?? null,
    created_at: isoTimestamp(row.created_at),
  };
}
