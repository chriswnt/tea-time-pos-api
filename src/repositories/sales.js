export async function lockProducts(queryable, productIds) {
  const result = await queryable.query(
    `SELECT id, name, price, active, inventory_enabled
     FROM products
     WHERE id = ANY($1::uuid[])
     ORDER BY id ASC
     FOR SHARE`,
    [productIds],
  );
  return result.rows;
}

export async function lockActiveCosts(queryable, productIds) {
  const result = await queryable.query(
    `SELECT id, product_id, unit_cost
     FROM product_cost_history
     WHERE product_id = ANY($1::uuid[]) AND status = 'ACTIVE'
     ORDER BY product_id ASC
     FOR SHARE`,
    [productIds],
  );
  return result.rows;
}

export async function lockStockBalances(queryable, productIds) {
  const result = await queryable.query(
    `SELECT id, product_id, qty_on_hand
     FROM stock_balances
     WHERE product_id = ANY($1::uuid[])
     ORDER BY product_id ASC
     FOR UPDATE`,
    [productIds],
  );
  return result.rows;
}

export async function nextInvoiceSequence(queryable, businessDate) {
  const result = await queryable.query(
    `INSERT INTO invoice_counters (business_date, next_seq)
     VALUES ($1, 1)
     ON CONFLICT (business_date)
     DO UPDATE SET next_seq = invoice_counters.next_seq + 1
     RETURNING next_seq`,
    [businessDate],
  );
  return Number(result.rows[0].next_seq);
}

export async function insertSale(queryable, sale) {
  await queryable.query(
    `INSERT INTO sales
       (id, invoice_no, cashier_id, business_date, subtotal, discount_total, total,
        payment_method, amount_received, change_amount, status, ktm, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'POSTED', $11, $3)`,
    [
      sale.id,
      sale.invoice_no,
      sale.cashier_id,
      sale.business_date,
      sale.subtotal,
      sale.discount_total,
      sale.total,
      sale.payment_method,
      sale.amount_received,
      sale.change_amount,
      sale.ktm,
    ],
  );
}

export async function insertSaleItem(queryable, item) {
  await queryable.query(
    `INSERT INTO sale_items
       (sale_id, product_id, product_name_snapshot, qty, unit_price, unit_cost,
        cost_version_id, discount, line_total)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      item.sale_id,
      item.product_id,
      item.product_name_snapshot,
      item.qty,
      item.unit_price,
      item.unit_cost,
      item.cost_version_id,
      item.discount,
      item.line_total,
    ],
  );
}

export async function insertStockMovement(queryable, movement) {
  await queryable.query(
    `INSERT INTO stock_movements
       (product_id, qty_delta, type, source_type, source_id, event_key, actor_id, reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      movement.product_id,
      movement.qty_delta,
      movement.type,
      movement.source_type,
      movement.source_id,
      movement.event_key,
      movement.actor_id,
      movement.reason ?? null,
    ],
  );
}

export async function deductStockBalance(queryable, productId, qty) {
  const result = await queryable.query(
    `UPDATE stock_balances
     SET qty_on_hand = qty_on_hand - $2
     WHERE product_id = $1 AND qty_on_hand >= $2
     RETURNING qty_on_hand`,
    [productId, qty],
  );
  return result.rows[0] ?? null;
}

export async function findActiveCashAccount(queryable, type) {
  const result = await queryable.query(
    `SELECT id, name, type
     FROM cash_accounts
     WHERE active = true AND opening_confirmed = true AND type = $1
     ORDER BY id ASC
     LIMIT 1`,
    [type],
  );
  return result.rows[0] ?? null;
}

export async function insertCashMovement(queryable, movement) {
  await queryable.query(
    `INSERT INTO cash_movements
       (account_id, amount_signed, business_date, source_type, source_id, event_key,
        description, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      movement.account_id,
      movement.amount_signed,
      movement.business_date,
      movement.source_type,
      movement.source_id,
      movement.event_key,
      movement.description ?? null,
      movement.created_by,
    ],
  );
}

export async function getSaleRow(queryable, id) {
  const result = await queryable.query(
    `SELECT s.id, s.invoice_no,
            to_char(s.business_date, 'YYYY-MM-DD') AS business_date,
            s.occurred_at, s.status, s.subtotal, s.discount_total, s.total,
            s.payment_method, s.amount_received, s.change_amount, s.ktm,
            s.cashier_id, p.name AS cashier_name
     FROM sales s
     JOIN profiles p ON p.id = s.cashier_id
     WHERE s.id = $1`,
    [id],
  );
  return result.rows[0] ?? null;
}

export async function listSaleItems(queryable, saleId) {
  const result = await queryable.query(
    `SELECT id, product_id, product_name_snapshot, qty, unit_price, unit_cost,
            cost_version_id, discount, line_total
     FROM sale_items
     WHERE sale_id = $1
     ORDER BY created_at ASC, id ASC`,
    [saleId],
  );
  return result.rows;
}

export async function listSales(
  queryable,
  { q, from, to, status, paymentMethod, cashierId, page, limit, includeCost },
) {
  const params = [];
  const conditions = [];

  if (cashierId) {
    params.push(cashierId);
    conditions.push(`s.cashier_id = $${params.length}`);
  }
  if (q) {
    params.push(`%${q}%`);
    conditions.push(`s.invoice_no ILIKE $${params.length}`);
  }
  if (from) {
    params.push(from);
    conditions.push(`s.business_date >= $${params.length}::date`);
  }
  if (to) {
    params.push(to);
    conditions.push(`s.business_date <= $${params.length}::date`);
  }
  if (status) {
    params.push(status);
    conditions.push(`s.status = $${params.length}`);
  }
  if (paymentMethod) {
    params.push(paymentMethod);
    conditions.push(`s.payment_method = $${params.length}`);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const countResult = await queryable.query(
    `SELECT count(*)::bigint AS total FROM sales s ${where}`,
    params,
  );

  const costSelect = includeCost
    ? `,
       (SELECT sum(si.qty * si.unit_cost) FROM sale_items si WHERE si.sale_id = s.id) AS total_hpp_raw,
       (SELECT count(*)::int FROM sale_items si WHERE si.sale_id = s.id AND si.unit_cost IS NULL) AS missing_cost_count`
    : '';

  const dataParams = [...params, limit, (page - 1) * limit];
  const result = await queryable.query(
    `SELECT s.id, s.invoice_no,
            to_char(s.business_date, 'YYYY-MM-DD') AS business_date,
            s.occurred_at, s.status, s.subtotal, s.discount_total, s.total,
            s.payment_method, s.amount_received, s.change_amount, s.ktm,
            s.cashier_id, p.name AS cashier_name,
            (SELECT count(*)::int FROM sale_items si WHERE si.sale_id = s.id) AS item_count,
            (SELECT COALESCE(sum(si.qty), 0)::int FROM sale_items si WHERE si.sale_id = s.id) AS qty_total
            ${costSelect}
     FROM sales s
     JOIN profiles p ON p.id = s.cashier_id
     ${where}
     ORDER BY s.occurred_at DESC, s.id DESC
     LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
    dataParams,
  );

  return { rows: result.rows, total: Number(countResult.rows[0]?.total ?? 0) };
}

export async function lockSaleRow(queryable, id) {
  const result = await queryable.query('SELECT * FROM sales WHERE id = $1 FOR UPDATE', [id]);
  return result.rows[0] ?? null;
}

export async function markSaleVoid(queryable, id) {
  const result = await queryable.query(
    `UPDATE sales SET status = 'VOID' WHERE id = $1 AND status = 'POSTED' RETURNING id`,
    [id],
  );
  return result.rows[0] ?? null;
}

export async function getSaleVoidRow(queryable, saleId) {
  const result = await queryable.query(
    `SELECT id, sale_id, actor_id, reason, return_details, refund_amount,
            refund_account_id, reversed_at,
            to_char(business_date, 'YYYY-MM-DD') AS business_date
     FROM sale_voids
     WHERE sale_id = $1`,
    [saleId],
  );
  return result.rows[0] ?? null;
}

export async function insertSaleVoid(queryable, voidRecord) {
  await queryable.query(
    `INSERT INTO sale_voids
       (id, sale_id, actor_id, reason, return_details, refund_amount,
        refund_account_id, business_date)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8)`,
    [
      voidRecord.id,
      voidRecord.sale_id,
      voidRecord.actor_id,
      voidRecord.reason,
      JSON.stringify(voidRecord.return_details ?? []),
      voidRecord.refund_amount,
      voidRecord.refund_account_id ?? null,
      voidRecord.business_date,
    ],
  );
}

export async function listSaleItemsWithProduct(queryable, saleId) {
  const result = await queryable.query(
    `SELECT si.id, si.product_id, si.product_name_snapshot, si.qty,
            si.unit_price, si.discount, si.line_total,
            p.inventory_enabled
     FROM sale_items si
     JOIN products p ON p.id = si.product_id
     WHERE si.sale_id = $1
     ORDER BY si.id ASC`,
    [saleId],
  );
  return result.rows;
}

export async function incrementStockBalance(queryable, productId, qty) {
  const result = await queryable.query(
    `UPDATE stock_balances
     SET qty_on_hand = qty_on_hand + $2
     WHERE product_id = $1
     RETURNING qty_on_hand`,
    [productId, qty],
  );
  return result.rows[0] ?? null;
}

export async function findOriginalSaleCashMovement(queryable, saleId) {
  const result = await queryable.query(
    `SELECT id, account_id, amount_signed, business_date
     FROM cash_movements
     WHERE source_type = 'SALE' AND source_id = $1
     ORDER BY created_at ASC
     LIMIT 1`,
    [saleId],
  );
  return result.rows[0] ?? null;
}

export async function findCashAccountById(queryable, id) {
  const result = await queryable.query(
    'SELECT id, name, type, active, opening_confirmed FROM cash_accounts WHERE id = $1',
    [id],
  );
  return result.rows[0] ?? null;
}
