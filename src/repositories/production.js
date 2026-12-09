export async function listProductionBatches(
  queryable,
  { from, to, status, productId, page, limit },
) {
  const params = [];
  const conditions = [];

  if (from) {
    params.push(from);
    conditions.push(`b.business_date >= $${params.length}::date`);
  }
  if (to) {
    params.push(to);
    conditions.push(`b.business_date <= $${params.length}::date`);
  }
  if (status) {
    params.push(status);
    conditions.push(`b.status = $${params.length}`);
  }
  if (productId) {
    params.push(productId);
    conditions.push(`b.product_id = $${params.length}`);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const countResult = await queryable.query(
    `SELECT count(*)::bigint AS total FROM production_batches b ${where}`,
    params,
  );

  const dataParams = [...params, limit, (page - 1) * limit];
  const result = await queryable.query(
    `SELECT b.id, b.batch_no, b.product_id, p.name AS product_name,
            b.recipe_id, r.version AS recipe_version, b.target_qty, b.qty_good,
            b.qty_waste, b.total_cost, b.status, b.notes, b.produced_at,
            to_char(b.business_date, 'YYYY-MM-DD') AS business_date, b.posted_at,
            b.created_at,
            (SELECT count(*)::int FROM production_items pi WHERE pi.batch_id = b.id) AS item_count
     FROM production_batches b
     JOIN products p ON p.id = b.product_id
     JOIN recipes r ON r.id = b.recipe_id
     ${where}
     ORDER BY b.produced_at DESC, b.id DESC
     LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
    dataParams,
  );

  return { rows: result.rows, total: Number(countResult.rows[0]?.total ?? 0) };
}

export async function getProductionBatchRow(queryable, id) {
  const result = await queryable.query(
    `SELECT b.id, b.batch_no, b.product_id, p.name AS product_name,
            b.recipe_id, r.version AS recipe_version, b.target_qty, b.qty_good,
            b.qty_waste, b.total_cost, b.status, b.notes, b.produced_at,
            to_char(b.business_date, 'YYYY-MM-DD') AS business_date, b.posted_at,
            b.created_at
     FROM production_batches b
     JOIN products p ON p.id = b.product_id
     JOIN recipes r ON r.id = b.recipe_id
     WHERE b.id = $1`,
    [id],
  );
  return result.rows[0] ?? null;
}

export async function lockProductionBatch(queryable, id) {
  const result = await queryable.query(
    'SELECT * FROM production_batches WHERE id = $1 FOR UPDATE',
    [id],
  );
  return result.rows[0] ?? null;
}

export async function insertProductionBatch(queryable, batch) {
  await queryable.query(
    `INSERT INTO production_batches
       (id, product_id, recipe_id, batch_no, produced_at, business_date,
        target_qty, qty_good, qty_waste, status, notes, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'DRAFT', $10, $11)`,
    [
      batch.id,
      batch.product_id,
      batch.recipe_id,
      batch.batch_no,
      batch.produced_at,
      batch.business_date,
      batch.target_qty,
      batch.qty_good,
      batch.qty_waste,
      batch.notes ?? null,
      batch.created_by,
    ],
  );
}

export async function insertProductionItem(queryable, item) {
  await queryable.query(
    `INSERT INTO production_items
       (batch_id, ingredient_id, qty_used, unit, cost_snapshot)
     VALUES ($1, $2, $3, $4, $5)`,
    [item.batch_id, item.ingredient_id, item.qty_used, item.unit, item.cost_snapshot],
  );
}

export async function deleteProductionItems(queryable, batchId) {
  await queryable.query('DELETE FROM production_items WHERE batch_id = $1', [batchId]);
}

export async function listProductionItems(queryable, batchId) {
  const result = await queryable.query(
    `SELECT pi.id, pi.batch_id, pi.ingredient_id, i.name AS ingredient_name,
            pi.qty_used, pi.unit, pi.cost_snapshot
     FROM production_items pi
     JOIN ingredients i ON i.id = pi.ingredient_id
     WHERE pi.batch_id = $1
     ORDER BY pi.created_at ASC, pi.id ASC`,
    [batchId],
  );
  return result.rows;
}

export async function updateProductionDraft(queryable, id, changes) {
  const columns = {
    target_qty: 'target_qty',
    qty_good: 'qty_good',
    qty_waste: 'qty_waste',
    produced_at: 'produced_at',
    business_date: 'business_date',
    notes: 'notes',
  };
  const params = [];
  const sets = [];
  for (const [field, column] of Object.entries(columns)) {
    if (!Object.hasOwn(changes, field)) continue;
    params.push(changes[field]);
    sets.push(`${column} = $${params.length}`);
  }
  if (sets.length === 0) return;
  params.push(id);
  await queryable.query(
    `UPDATE production_batches SET ${sets.join(', ')}
     WHERE id = $${params.length} AND status = 'DRAFT'`,
    params,
  );
}

export async function lockIngredientsForProduction(queryable, ids) {
  if (ids.length === 0) return [];
  const result = await queryable.query(
    'SELECT * FROM ingredients WHERE id = ANY($1::uuid[]) ORDER BY id ASC FOR UPDATE',
    [ids],
  );
  return result.rows;
}

export async function lockProductForProduction(queryable, productId) {
  const result = await queryable.query(
    'SELECT id, name, active, inventory_enabled FROM products WHERE id = $1 FOR UPDATE',
    [productId],
  );
  return result.rows[0] ?? null;
}

export async function updateProductionItemCost(queryable, itemId, cost) {
  await queryable.query(
    'UPDATE production_items SET cost_snapshot = $2 WHERE id = $1',
    [itemId, cost],
  );
}

export async function markProductionPosted(queryable, id, totalCost) {
  const result = await queryable.query(
    `UPDATE production_batches
     SET status = 'POSTED', total_cost = $2, posted_at = now()
     WHERE id = $1 AND status = 'DRAFT'
     RETURNING id`,
    [id, totalCost],
  );
  return result.rows[0] ?? null;
}
