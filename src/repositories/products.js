export async function listProducts(queryable, { q, isActive, forceActive, page, limit }) {
  const params = [];
  const conditions = [];

  if (forceActive) {
    conditions.push('p.active = true');
  } else if (isActive !== undefined) {
    params.push(isActive);
    conditions.push(`p.active = $${params.length}`);
  }

  if (q) {
    params.push(`%${q}%`);
    conditions.push(`(p.name ILIKE $${params.length} OR p.sku ILIKE $${params.length})`);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const countResult = await queryable.query(
    `SELECT count(*)::bigint AS total FROM products p ${where}`,
    params,
  );

  const offset = (page - 1) * limit;
  const dataParams = [...params, limit, offset];
  const limitIndex = dataParams.length - 1;
  const offsetIndex = dataParams.length;
  const result = await queryable.query(
    `SELECT
       p.id, p.sku, p.name, p.size_ml, p.price, p.description, p.image_path,
       p.active, p.inventory_enabled, p.created_at, p.updated_at,
       pch.unit_cost AS active_unit_cost,
       sb.qty_on_hand,
       bs.inventory_mode
     FROM products p
     LEFT JOIN product_cost_history pch
       ON pch.product_id = p.id AND pch.status = 'ACTIVE'
     LEFT JOIN stock_balances sb ON sb.product_id = p.id
     LEFT JOIN business_settings bs ON bs.id = 1
     ${where}
     ORDER BY p.name ASC, p.id ASC
     LIMIT $${limitIndex} OFFSET $${offsetIndex}`,
    dataParams,
  );

  return { rows: result.rows, total: Number(countResult.rows[0]?.total ?? 0) };
}

export async function getProductRow(queryable, id, { includeInactive = true } = {}) {
  const result = await queryable.query(
    `SELECT
       p.id, p.sku, p.name, p.size_ml, p.price, p.description, p.image_path,
       p.active, p.inventory_enabled, p.created_at, p.updated_at,
       pch.unit_cost AS active_unit_cost,
       sb.qty_on_hand,
       bs.inventory_mode
     FROM products p
     LEFT JOIN product_cost_history pch
       ON pch.product_id = p.id AND pch.status = 'ACTIVE'
     LEFT JOIN stock_balances sb ON sb.product_id = p.id
     LEFT JOIN business_settings bs ON bs.id = 1
     WHERE p.id = $1 AND ($2::boolean OR p.active = true)`,
    [id, includeInactive],
  );
  return result.rows[0] ?? null;
}

export async function lockProductRow(queryable, id) {
  const result = await queryable.query(
    'SELECT id, active FROM products WHERE id = $1 FOR UPDATE',
    [id],
  );
  return result.rows[0] ?? null;
}

export async function insertProduct(queryable, product) {
  await queryable.query(
    `INSERT INTO products
       (id, sku, name, size_ml, price, description, image_path, active, inventory_enabled, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      product.id,
      product.sku,
      product.name,
      product.size_ml,
      product.price,
      product.description,
      product.image_path,
      product.active,
      product.inventory_enabled,
      product.created_by,
    ],
  );
}

const UPDATE_COLUMNS = Object.freeze({
  name: 'name',
  sku: 'sku',
  selling_price: 'price',
  size_ml: 'size_ml',
  description: 'description',
  image_url: 'image_path',
  is_active: 'active',
  inventory_enabled: 'inventory_enabled',
});

export async function updateProductRow(queryable, id, changes) {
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
    `UPDATE products SET ${sets.join(', ')} WHERE id = $${params.length}`,
    params,
  );
}

export async function countProductReferences(queryable, id) {
  const result = await queryable.query(
    `SELECT
       (SELECT count(*)::int FROM sale_items WHERE product_id = $1) AS sale_items,
       (SELECT count(*)::int FROM product_cost_history WHERE product_id = $1) AS cost_history,
       (SELECT count(*)::int FROM recipes WHERE product_id = $1) AS recipes,
       (SELECT count(*)::int FROM production_batches WHERE product_id = $1) AS production_batches,
       (SELECT count(*)::int FROM stock_movements WHERE product_id = $1) AS stock_movements,
       (SELECT count(*)::int FROM stock_balances WHERE product_id = $1) AS stock_balances`,
    [id],
  );
  const row = result.rows[0] ?? {};
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [key, Number(value)]));
}

export async function deleteProductRow(queryable, id) {
  await queryable.query('DELETE FROM products WHERE id = $1', [id]);
}

export async function setProductActive(queryable, id, active) {
  await queryable.query('UPDATE products SET active = $1 WHERE id = $2', [active, id]);
}
