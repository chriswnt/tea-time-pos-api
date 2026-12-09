export async function listExpenseCategories(queryable, { isActive } = {}) {
  const params = [];
  let where = '';
  if (isActive !== undefined) {
    params.push(isActive);
    where = 'WHERE active = $1';
  }
  const result = await queryable.query(
    `SELECT id, name, accounting_type, active
     FROM expense_categories
     ${where}
     ORDER BY name ASC, id ASC`,
    params,
  );
  return result.rows;
}

export async function getExpenseCategory(queryable, id) {
  const result = await queryable.query(
    'SELECT id, name, accounting_type, active FROM expense_categories WHERE id = $1',
    [id],
  );
  return result.rows[0] ?? null;
}

export async function listExpenses(
  queryable,
  { q, from, to, status, categoryId, page, limit },
) {
  const params = [];
  const conditions = [];

  if (q) {
    params.push(`%${q}%`);
    conditions.push(`e.description ILIKE $${params.length}`);
  }
  if (from) {
    params.push(from);
    conditions.push(`e.expense_date >= $${params.length}::date`);
  }
  if (to) {
    params.push(to);
    conditions.push(`e.expense_date <= $${params.length}::date`);
  }
  if (status) {
    params.push(status);
    conditions.push(`e.status = $${params.length}`);
  }
  if (categoryId) {
    params.push(categoryId);
    conditions.push(`e.category_id = $${params.length}`);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const countResult = await queryable.query(
    `SELECT count(*)::bigint AS total FROM expenses e ${where}`,
    params,
  );

  const dataParams = [...params, limit, (page - 1) * limit];
  const result = await queryable.query(
    `SELECT e.id, e.category_id, e.description, e.amount,
            to_char(e.expense_date, 'YYYY-MM-DD') AS date,
            e.account_id, e.status, e.source_ref, e.notes, e.posted_at,
            e.reversed_at, to_char(e.reversal_date, 'YYYY-MM-DD') AS reversal_date,
            e.reversal_reason, e.created_by, e.created_at,
            c.name AS category_name, c.accounting_type AS category_accounting_type
     FROM expenses e
     JOIN expense_categories c ON c.id = e.category_id
     ${where}
     ORDER BY e.expense_date DESC, e.created_at DESC, e.id DESC
     LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
    dataParams,
  );

  return { rows: result.rows, total: Number(countResult.rows[0]?.total ?? 0) };
}

export async function getExpenseRow(queryable, id) {
  const result = await queryable.query(
    `SELECT e.id, e.category_id, e.description, e.amount,
            to_char(e.expense_date, 'YYYY-MM-DD') AS date,
            e.account_id, e.status, e.source_ref, e.notes, e.posted_at,
            e.reversed_at, to_char(e.reversal_date, 'YYYY-MM-DD') AS reversal_date,
            e.reversal_reason, e.created_by, e.created_at,
            c.name AS category_name, c.accounting_type AS category_accounting_type
     FROM expenses e
     JOIN expense_categories c ON c.id = e.category_id
     WHERE e.id = $1`,
    [id],
  );
  return result.rows[0] ?? null;
}

export async function lockExpenseRow(queryable, id) {
  const result = await queryable.query('SELECT * FROM expenses WHERE id = $1 FOR UPDATE', [id]);
  return result.rows[0] ?? null;
}

export async function insertExpense(queryable, expense) {
  await queryable.query(
    `INSERT INTO expenses
       (id, category_id, description, amount, expense_date, account_id, status, notes, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, 'DRAFT', $7, $8)`,
    [
      expense.id,
      expense.category_id,
      expense.description,
      expense.amount,
      expense.date,
      expense.account_id,
      expense.notes,
      expense.created_by,
    ],
  );
}

const UPDATE_COLUMNS = Object.freeze({
  category_id: 'category_id',
  description: 'description',
  amount: 'amount',
  date: 'expense_date',
  account_id: 'account_id',
  notes: 'notes',
});

export async function updateExpenseRow(queryable, id, changes) {
  const params = [];
  const sets = [];
  for (const [field, column] of Object.entries(UPDATE_COLUMNS)) {
    if (!Object.hasOwn(changes, field)) continue;
    params.push(changes[field]);
    sets.push(`${column} = $${params.length}`);
  }
  if (sets.length === 0) return;

  params.push(id);
  await queryable.query(
    `UPDATE expenses SET ${sets.join(', ')} WHERE id = $${params.length} AND status = 'DRAFT'`,
    params,
  );
}

export async function deleteExpenseRow(queryable, id) {
  await queryable.query('DELETE FROM expenses WHERE id = $1 AND status = $2', [id, 'DRAFT']);
}

export async function markExpensePosted(queryable, id) {
  const result = await queryable.query(
    `UPDATE expenses SET status = 'POSTED', posted_at = now()
     WHERE id = $1 AND status = 'DRAFT'
     RETURNING id`,
    [id],
  );
  return result.rows[0] ?? null;
}

export async function markExpenseReversed(queryable, id, { date, reason }) {
  const result = await queryable.query(
    `UPDATE expenses
     SET status = 'REVERSED', reversed_at = now(), reversal_date = $2, reversal_reason = $3
     WHERE id = $1 AND status = 'POSTED'
     RETURNING id`,
    [id, date, reason],
  );
  return result.rows[0] ?? null;
}
