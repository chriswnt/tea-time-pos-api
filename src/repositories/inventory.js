function buildInventorySource() {
  return `
    SELECT 'INGREDIENT'::text AS item_type, i.id, i.name, i.base_unit AS unit,
           i.active, true AS tracking_enabled, i.low_stock_threshold,
           sb.qty_on_hand, (sb.id IS NOT NULL) AS configured
    FROM ingredients i
    LEFT JOIN stock_balances sb ON sb.ingredient_id = i.id
    UNION ALL
    SELECT 'PRODUCT'::text AS item_type, p.id, p.name, 'botol'::text AS unit,
           p.active, p.inventory_enabled AS tracking_enabled, NULL::numeric AS low_stock_threshold,
           sb.qty_on_hand, (sb.id IS NOT NULL) AS configured
    FROM products p
    LEFT JOIN stock_balances sb ON sb.product_id = p.id
  `;
}

export async function listInventory(
  queryable,
  { type, q, lowStock, page, limit },
) {
  const params = [];
  const conditions = [];

  if (type) {
    params.push(type);
    conditions.push(`items.item_type = $${params.length}`);
  }
  if (q) {
    params.push(`%${q}%`);
    conditions.push(`items.name ILIKE $${params.length}`);
  }
  if (lowStock === true) {
    conditions.push(
      `(items.item_type = 'INGREDIENT' AND items.low_stock_threshold IS NOT NULL
        AND items.qty_on_hand IS NOT NULL AND items.qty_on_hand <= items.low_stock_threshold)`,
    );
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const source = buildInventorySource();
  const countResult = await queryable.query(
    `SELECT count(*)::bigint AS total FROM (${source}) items ${where}`,
    params,
  );

  const dataParams = [...params, limit, (page - 1) * limit];
  const result = await queryable.query(
    `SELECT items.* FROM (${source}) items
     ${where}
     ORDER BY items.name ASC, items.id ASC
     LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
    dataParams,
  );

  return { rows: result.rows, total: Number(countResult.rows[0]?.total ?? 0) };
}

export async function listStockMovements(
  queryable,
  { itemType, itemId, from, to, type, timezone, page, limit },
) {
  const params = [timezone];
  const conditions = ['($1::text IS NOT NULL)'];

  if (itemType) {
    params.push(itemType);
    conditions.push(
      `(($${params.length} = 'INGREDIENT' AND sm.ingredient_id IS NOT NULL)
        OR ($${params.length} = 'PRODUCT' AND sm.product_id IS NOT NULL))`,
    );
  }
  if (itemId) {
    params.push(itemId);
    conditions.push(`(sm.ingredient_id = $${params.length} OR sm.product_id = $${params.length})`);
  }
  if (from) {
    params.push(from);
    conditions.push(`(sm.event_at AT TIME ZONE $1)::date >= $${params.length}::date`);
  }
  if (to) {
    params.push(to);
    conditions.push(`(sm.event_at AT TIME ZONE $1)::date <= $${params.length}::date`);
  }
  if (type) {
    params.push(type);
    conditions.push(`sm.type = $${params.length}`);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const countResult = await queryable.query(
    `SELECT count(*)::bigint AS total FROM stock_movements sm ${where}`,
    params,
  );

  const dataParams = [...params, limit, (page - 1) * limit];
  const result = await queryable.query(
    `SELECT sm.id, sm.ingredient_id, sm.product_id, sm.qty_delta, sm.type,
            sm.source_type, sm.source_id, sm.event_at, sm.reason,
            COALESCE(i.name, p.name) AS item_name,
            CASE WHEN sm.ingredient_id IS NOT NULL THEN 'INGREDIENT' ELSE 'PRODUCT' END AS item_type,
            pr.name AS actor_name, sm.actor_id
     FROM stock_movements sm
     LEFT JOIN ingredients i ON i.id = sm.ingredient_id
     LEFT JOIN products p ON p.id = sm.product_id
     LEFT JOIN profiles pr ON pr.id = sm.actor_id
     ${where}
     ORDER BY sm.event_at DESC, sm.id DESC
     LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
    dataParams,
  );

  return { rows: result.rows, total: Number(countResult.rows[0]?.total ?? 0) };
}

export async function lockInventoryItem(queryable, itemType, itemId) {
  if (itemType === 'INGREDIENT') {
    const result = await queryable.query(
      'SELECT id, name, active, base_unit FROM ingredients WHERE id = $1 FOR UPDATE',
      [itemId],
    );
    return result.rows[0] ?? null;
  }
  const result = await queryable.query(
    'SELECT id, name, active, inventory_enabled FROM products WHERE id = $1 FOR UPDATE',
    [itemId],
  );
  return result.rows[0] ?? null;
}

export async function getStockBalance(queryable, itemType, itemId, { forUpdate = false } = {}) {
  const column = itemType === 'INGREDIENT' ? 'ingredient_id' : 'product_id';
  const result = await queryable.query(
    `SELECT id, ingredient_id, product_id, qty_on_hand
     FROM stock_balances
     WHERE ${column} = $1${forUpdate ? ' FOR UPDATE' : ''}`,
    [itemId],
  );
  return result.rows[0] ?? null;
}

export async function upsertStockBalance(queryable, itemType, itemId, qty) {
  if (itemType === 'INGREDIENT') {
    await queryable.query(
      `INSERT INTO stock_balances (ingredient_id, qty_on_hand)
       VALUES ($1, $2)
       ON CONFLICT (ingredient_id) DO UPDATE SET qty_on_hand = EXCLUDED.qty_on_hand`,
      [itemId, qty],
    );
    return;
  }
  await queryable.query(
    `INSERT INTO stock_balances (product_id, qty_on_hand)
     VALUES ($1, $2)
     ON CONFLICT (product_id) DO UPDATE SET qty_on_hand = EXCLUDED.qty_on_hand`,
    [itemId, qty],
  );
}

export async function incrementStockBalance(queryable, itemType, itemId, qty) {
  if (itemType === 'INGREDIENT') {
    await queryable.query(
      `INSERT INTO stock_balances (ingredient_id, qty_on_hand)
       VALUES ($1, $2)
       ON CONFLICT (ingredient_id)
       DO UPDATE SET qty_on_hand = stock_balances.qty_on_hand + EXCLUDED.qty_on_hand`,
      [itemId, qty],
    );
    return;
  }
  await queryable.query(
    `INSERT INTO stock_balances (product_id, qty_on_hand)
     VALUES ($1, $2)
     ON CONFLICT (product_id)
     DO UPDATE SET qty_on_hand = stock_balances.qty_on_hand + EXCLUDED.qty_on_hand`,
    [itemId, qty],
  );
}

export async function decreaseStockBalance(queryable, itemType, itemId, qty) {
  const column = itemType === 'INGREDIENT' ? 'ingredient_id' : 'product_id';
  const result = await queryable.query(
    `UPDATE stock_balances
     SET qty_on_hand = qty_on_hand - $2
     WHERE ${column} = $1 AND qty_on_hand >= $2
     RETURNING qty_on_hand`,
    [itemId, qty],
  );
  return result.rows[0] ?? null;
}

export async function insertStockMovement(queryable, movement) {
  await queryable.query(
    `INSERT INTO stock_movements
       (id, ingredient_id, product_id, qty_delta, type, source_type, source_id,
        event_key, actor_id, reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      movement.id,
      movement.item_type === 'INGREDIENT' ? movement.item_id : null,
      movement.item_type === 'PRODUCT' ? movement.item_id : null,
      movement.qty_delta,
      movement.type,
      movement.source_type,
      movement.source_id ?? null,
      movement.event_key,
      movement.actor_id,
      movement.reason ?? null,
    ],
  );
}

export async function getStockMovementRow(queryable, id) {
  const result = await queryable.query(
    `SELECT sm.id, sm.ingredient_id, sm.product_id, sm.qty_delta, sm.type,
            sm.source_type, sm.source_id, sm.event_at, sm.reason,
            COALESCE(i.name, p.name) AS item_name,
            CASE WHEN sm.ingredient_id IS NOT NULL THEN 'INGREDIENT' ELSE 'PRODUCT' END AS item_type,
            sm.actor_id, pr.name AS actor_name
     FROM stock_movements sm
     LEFT JOIN ingredients i ON i.id = sm.ingredient_id
     LEFT JOIN products p ON p.id = sm.product_id
     LEFT JOIN profiles pr ON pr.id = sm.actor_id
     WHERE sm.id = $1`,
    [id],
  );
  return result.rows[0] ?? null;
}
