export async function listSaleEvents(queryable, { from, to, cashierId, paymentMethod }) {
  const params = [from, to];
  let filter = '';
  if (cashierId) {
    params.push(cashierId);
    filter += ` AND s.cashier_id = $${params.length}`;
  }
  if (paymentMethod) {
    params.push(paymentMethod);
    filter += ` AND s.payment_method = $${params.length}`;
  }
  const result = await queryable.query(
    `SELECT s.id, to_char(s.business_date, 'YYYY-MM-DD') AS business_date,
            s.payment_method, s.subtotal, s.discount_total, s.total, s.status,
            s.cashier_id
     FROM sales s
     WHERE s.business_date BETWEEN $1::date AND $2::date${filter}
     ORDER BY s.business_date ASC, s.id ASC`,
    params,
  );
  return result.rows;
}

export async function listSaleItemEvents(queryable, { from, to, cashierId, paymentMethod }) {
  const params = [from, to];
  let filter = '';
  if (cashierId) {
    params.push(cashierId);
    filter += ` AND s.cashier_id = $${params.length}`;
  }
  if (paymentMethod) {
    params.push(paymentMethod);
    filter += ` AND s.payment_method = $${params.length}`;
  }
  const result = await queryable.query(
    `SELECT si.sale_id, si.product_id, si.product_name_snapshot,
            si.qty, si.unit_price, si.unit_cost, si.line_total
     FROM sale_items si
     JOIN sales s ON s.id = si.sale_id
     WHERE s.business_date BETWEEN $1::date AND $2::date${filter}
     ORDER BY si.sale_id ASC, si.id ASC`,
    params,
  );
  return result.rows;
}

export async function listVoidEvents(queryable, { from, to, cashierId, paymentMethod }) {
  const params = [from, to];
  let filter = '';
  if (cashierId) {
    params.push(cashierId);
    filter += ` AND s.cashier_id = $${params.length}`;
  }
  if (paymentMethod) {
    params.push(paymentMethod);
    filter += ` AND s.payment_method = $${params.length}`;
  }
  const result = await queryable.query(
    `SELECT sv.id, sv.sale_id, to_char(sv.business_date, 'YYYY-MM-DD') AS business_date,
            sv.refund_amount, s.payment_method, s.subtotal, s.discount_total, s.total,
            s.cashier_id
     FROM sale_voids sv
     JOIN sales s ON s.id = sv.sale_id
     WHERE sv.business_date BETWEEN $1::date AND $2::date${filter}
     ORDER BY sv.business_date ASC, sv.id ASC`,
    params,
  );
  return result.rows;
}

export async function listVoidItemEvents(queryable, { from, to, cashierId, paymentMethod }) {
  const params = [from, to];
  let filter = '';
  if (cashierId) {
    params.push(cashierId);
    filter += ` AND s.cashier_id = $${params.length}`;
  }
  if (paymentMethod) {
    params.push(paymentMethod);
    filter += ` AND s.payment_method = $${params.length}`;
  }
  const result = await queryable.query(
    `SELECT sv.sale_id, si.product_id, si.product_name_snapshot,
            si.qty, si.unit_cost, si.line_total
     FROM sale_voids sv
     JOIN sales s ON s.id = sv.sale_id
     JOIN sale_items si ON si.sale_id = sv.sale_id
     WHERE sv.business_date BETWEEN $1::date AND $2::date${filter}
     ORDER BY sv.sale_id ASC, si.id ASC`,
    params,
  );
  return result.rows;
}

export async function listExpenseEvents(queryable, { from, to }) {
  const result = await queryable.query(
    `SELECT e.id, to_char(e.expense_date, 'YYYY-MM-DD') AS expense_date,
            e.amount, e.status,
            to_char(e.reversal_date, 'YYYY-MM-DD') AS reversal_date,
            c.accounting_type
     FROM expenses e
     JOIN expense_categories c ON c.id = e.category_id
     WHERE (e.expense_date BETWEEN $1::date AND $2::date)
        OR (e.status = 'REVERSED' AND e.reversal_date BETWEEN $1::date AND $2::date)
     ORDER BY e.expense_date ASC, e.id ASC`,
    [from, to],
  );
  return result.rows;
}

export async function listConfiguredCashAccounts(queryable) {
  const result = await queryable.query(
    `SELECT id, name, type, opening_confirmed
     FROM cash_accounts
     WHERE active = true AND opening_confirmed = true
     ORDER BY name ASC, id ASC`,
  );
  return result.rows;
}

export async function cashOpeningBalances(queryable, { from, accountId }) {
  const params = [from];
  let filter = '';
  if (accountId) {
    params.push(accountId);
    filter = ` AND account_id = $${params.length}`;
  }
  const result = await queryable.query(
    `SELECT account_id, COALESCE(sum(amount_signed), 0) AS total
     FROM cash_movements
     WHERE status = 'POSTED' AND business_date < $1::date${filter}
     GROUP BY account_id`,
    params,
  );
  return result.rows;
}

export async function cashPeriodTotals(queryable, { from, to, accountId }) {
  const params = [from, to];
  let filter = '';
  if (accountId) {
    params.push(accountId);
    filter = ` AND account_id = $${params.length}`;
  }
  const result = await queryable.query(
    `SELECT account_id,
            COALESCE(sum(CASE WHEN amount_signed > 0 THEN amount_signed ELSE 0 END), 0) AS inflow,
            COALESCE(sum(CASE WHEN amount_signed < 0 THEN -amount_signed ELSE 0 END), 0) AS outflow,
            COALESCE(sum(amount_signed), 0) AS net
     FROM cash_movements
     WHERE status = 'POSTED' AND business_date BETWEEN $1::date AND $2::date${filter}
     GROUP BY account_id`,
    params,
  );
  return result.rows;
}

export async function listCapitalContributions(queryable, { from, to, memberId }) {
  const params = [from, to];
  let filter = '';
  if (memberId) {
    params.push(memberId);
    filter = ` AND c.member_id = $${params.length}`;
  }
  const result = await queryable.query(
    `SELECT c.id, c.member_id, m.name AS member_name, c.amount,
            to_char(c.contribution_date, 'YYYY-MM-DD') AS contribution_date,
            c.allocation_period
     FROM capital_contributions c
     JOIN members m ON m.id = c.member_id
     WHERE c.status = 'POSTED'
       AND c.contribution_date BETWEEN $1::date AND $2::date${filter}
     ORDER BY c.contribution_date ASC, c.id ASC`,
    params,
  );
  return result.rows;
}

export async function countLowStockItems(queryable) {
  const result = await queryable.query(
    `SELECT count(*)::int AS count
     FROM stock_balances sb
     JOIN ingredients i ON i.id = sb.ingredient_id
     WHERE i.active = true
       AND i.low_stock_threshold IS NOT NULL
       AND sb.qty_on_hand <= i.low_stock_threshold`,
  );
  return Number(result.rows[0]?.count ?? 0);
}
