export async function listIngredients(
  queryable,
  { q, type, isActive, page, limit },
) {
  const params = [];
  const conditions = [];

  if (q) {
    params.push(`%${q}%`);
    conditions.push(`name ILIKE $${params.length}`);
  }
  if (type) {
    params.push(type);
    conditions.push(`type = $${params.length}`);
  }
  if (isActive !== undefined) {
    params.push(isActive);
    conditions.push(`active = $${params.length}`);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const countResult = await queryable.query(
    `SELECT count(*)::bigint AS total FROM ingredients ${where}`,
    params,
  );

  const dataParams = [...params, limit, (page - 1) * limit];
  const result = await queryable.query(
    `SELECT id, name, type, base_unit, purchase_price, package_qty, package_unit,
            conversion_factor, unit_cost, low_stock_threshold, is_free, active,
            created_at, updated_at
     FROM ingredients
     ${where}
     ORDER BY name ASC, id ASC
     LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
    dataParams,
  );

  return { rows: result.rows, total: Number(countResult.rows[0]?.total ?? 0) };
}

export async function getIngredientRow(queryable, id) {
  const result = await queryable.query(
    `SELECT id, name, type, base_unit, purchase_price, package_qty, package_unit,
            conversion_factor, unit_cost, low_stock_threshold, is_free, active,
            created_at, updated_at
     FROM ingredients WHERE id = $1`,
    [id],
  );
  return result.rows[0] ?? null;
}

export async function lockIngredientRow(queryable, id) {
  const result = await queryable.query(
    'SELECT * FROM ingredients WHERE id = $1 FOR UPDATE',
    [id],
  );
  return result.rows[0] ?? null;
}

export async function insertIngredient(queryable, ingredient) {
  await queryable.query(
    `INSERT INTO ingredients
       (id, name, type, base_unit, purchase_price, package_qty, package_unit,
        conversion_factor, unit_cost, low_stock_threshold, is_free, active, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    [
      ingredient.id,
      ingredient.name,
      ingredient.type,
      ingredient.base_unit,
      ingredient.purchase_price,
      ingredient.package_qty,
      ingredient.package_unit,
      ingredient.conversion_factor,
      ingredient.unit_cost,
      ingredient.low_stock_threshold,
      ingredient.is_free,
      ingredient.active,
      ingredient.created_by,
    ],
  );
}

const UPDATE_COLUMNS = Object.freeze({
  name: 'name',
  type: 'type',
  base_unit: 'base_unit',
  purchase_price: 'purchase_price',
  package_qty: 'package_qty',
  package_unit: 'package_unit',
  conversion_factor: 'conversion_factor',
  unit_cost: 'unit_cost',
  low_stock_threshold: 'low_stock_threshold',
  is_free: 'is_free',
  is_active: 'active',
});

export async function updateIngredientRow(queryable, id, changes) {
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
    `UPDATE ingredients SET ${sets.join(', ')} WHERE id = $${params.length}`,
    params,
  );
}

export async function countIngredientReferences(queryable, id) {
  const result = await queryable.query(
    `SELECT
       (SELECT count(*)::int FROM recipe_items WHERE ingredient_id = $1) AS recipe_items,
       (SELECT count(*)::int FROM stock_movements WHERE ingredient_id = $1) AS stock_movements,
       (SELECT count(*)::int FROM purchase_items WHERE ingredient_id = $1) AS purchase_items,
       (SELECT count(*)::int FROM production_items WHERE ingredient_id = $1) AS production_items,
       (SELECT count(*)::int FROM stock_balances WHERE ingredient_id = $1) AS stock_balances`,
    [id],
  );
  const row = result.rows[0] ?? {};
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [key, Number(value)]));
}

export async function deleteIngredientRow(queryable, id) {
  await queryable.query('DELETE FROM ingredients WHERE id = $1', [id]);
}

export async function setIngredientActive(queryable, id, active) {
  await queryable.query('UPDATE ingredients SET active = $1 WHERE id = $2', [active, id]);
}
