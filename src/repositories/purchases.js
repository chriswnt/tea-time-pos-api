export async function listPurchases(
  queryable,
  { q, from, to, receiptStatus, paymentStatus, page, limit },
) {
  const params = [];
  const conditions = [];

  if (q) {
    params.push(`%${q}%`);
    conditions.push(`(p.number ILIKE $${params.length} OR p.supplier ILIKE $${params.length})`);
  }
  if (from) {
    params.push(from);
    conditions.push(`p.purchase_date >= $${params.length}::date`);
  }
  if (to) {
    params.push(to);
    conditions.push(`p.purchase_date <= $${params.length}::date`);
  }
  if (receiptStatus) {
    params.push(receiptStatus);
    conditions.push(`p.receipt_status = $${params.length}`);
  }
  if (paymentStatus) {
    params.push(paymentStatus);
    conditions.push(`p.payment_status = $${params.length}`);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const countResult = await queryable.query(
    `SELECT count(*)::bigint AS total FROM purchases p ${where}`,
    params,
  );

  const dataParams = [...params, limit, (page - 1) * limit];
  const result = await queryable.query(
    `SELECT p.id, p.number, p.supplier, p.purchaser_id,
            to_char(p.purchase_date, 'YYYY-MM-DD') AS purchase_date,
            p.total, p.receipt_status, p.payment_status, p.notes,
            p.received_at, p.created_at,
            (SELECT count(*)::int FROM purchase_items pi WHERE pi.purchase_id = p.id) AS item_count
     FROM purchases p
     ${where}
     ORDER BY p.purchase_date DESC, p.created_at DESC, p.id DESC
     LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
    dataParams,
  );

  return { rows: result.rows, total: Number(countResult.rows[0]?.total ?? 0) };
}

export async function getPurchaseRow(queryable, id) {
  const result = await queryable.query(
    `SELECT p.id, p.number, p.supplier, p.purchaser_id,
            to_char(p.purchase_date, 'YYYY-MM-DD') AS purchase_date,
            p.total, p.receipt_status, p.payment_status, p.notes,
            p.received_at, p.created_at
     FROM purchases p WHERE p.id = $1`,
    [id],
  );
  return result.rows[0] ?? null;
}

export async function lockPurchaseRow(queryable, id) {
  const result = await queryable.query('SELECT * FROM purchases WHERE id = $1 FOR UPDATE', [id]);
  return result.rows[0] ?? null;
}

export async function insertPurchase(queryable, purchase) {
  await queryable.query(
    `INSERT INTO purchases
       (id, number, supplier, purchaser_id, purchase_date, total,
        receipt_status, payment_status, notes, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, 'DRAFT', 'UNPAID', $7, $4)`,
    [
      purchase.id,
      purchase.number,
      purchase.supplier,
      purchase.purchaser_id,
      purchase.date,
      purchase.total,
      purchase.notes ?? null,
    ],
  );
}

export async function insertPurchaseItem(queryable, item) {
  await queryable.query(
    `INSERT INTO purchase_items
       (purchase_id, ingredient_id, qty, unit, qty_base, unit_price, line_total)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      item.purchase_id,
      item.ingredient_id,
      item.qty,
      item.unit,
      item.qty_base,
      item.unit_price,
      item.line_total,
    ],
  );
}

export async function deletePurchaseItems(queryable, purchaseId) {
  await queryable.query('DELETE FROM purchase_items WHERE purchase_id = $1', [purchaseId]);
}

export async function updatePurchaseDraft(queryable, id, changes) {
  const params = [];
  const sets = [];
  const columns = { supplier: 'supplier', date: 'purchase_date', total: 'total', notes: 'notes' };
  for (const [field, column] of Object.entries(columns)) {
    if (!Object.hasOwn(changes, field)) continue;
    params.push(changes[field]);
    sets.push(`${column} = $${params.length}`);
  }
  if (sets.length === 0) return;
  params.push(id);
  await queryable.query(
    `UPDATE purchases SET ${sets.join(', ')} WHERE id = $${params.length} AND receipt_status = 'DRAFT'`,
    params,
  );
}

export async function listPurchaseItems(queryable, purchaseId) {
  const result = await queryable.query(
    `SELECT pi.id, pi.purchase_id, pi.ingredient_id, i.name AS ingredient_name,
            pi.qty, pi.unit, pi.qty_base, pi.unit_price, pi.line_total
     FROM purchase_items pi
     JOIN ingredients i ON i.id = pi.ingredient_id
     WHERE pi.purchase_id = $1
     ORDER BY pi.created_at ASC, pi.id ASC`,
    [purchaseId],
  );
  return result.rows;
}

export async function markPurchaseReceived(queryable, id) {
  const result = await queryable.query(
    `UPDATE purchases
     SET receipt_status = 'RECEIVED', received_at = now()
     WHERE id = $1 AND receipt_status IN ('DRAFT', 'PENDING')
     RETURNING id`,
    [id],
  );
  return result.rows[0] ?? null;
}

export async function insertPurchasePayment(queryable, payment) {
  await queryable.query(
    `INSERT INTO purchase_payments
       (id, purchase_id, account_id, amount, payment_date, reference, status, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, 'PAID', $7)`,
    [
      payment.id,
      payment.purchase_id,
      payment.account_id,
      payment.amount,
      payment.date,
      payment.reference ?? null,
      payment.created_by,
    ],
  );
}

export async function markPurchasePaid(queryable, id) {
  const result = await queryable.query(
    `UPDATE purchases SET payment_status = 'PAID'
     WHERE id = $1 AND payment_status <> 'PAID'
     RETURNING id`,
    [id],
  );
  return result.rows[0] ?? null;
}

export async function listPurchasePayments(queryable, purchaseId) {
  const result = await queryable.query(
    `SELECT id, purchase_id, account_id, amount,
            to_char(payment_date, 'YYYY-MM-DD') AS payment_date,
            reference, status, created_at
     FROM purchase_payments
     WHERE purchase_id = $1
     ORDER BY created_at ASC, id ASC`,
    [purchaseId],
  );
  return result.rows;
}

export async function findPurchasePaymentBySource(queryable, purchaseId) {
  const result = await queryable.query(
    `SELECT id FROM purchase_payments WHERE purchase_id = $1 LIMIT 1`,
    [purchaseId],
  );
  return result.rows[0] ?? null;
}
