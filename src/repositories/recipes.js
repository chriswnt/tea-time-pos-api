export async function lockProductRow(queryable, id) {
  const result = await queryable.query(
    'SELECT id, name, price, active FROM products WHERE id = $1 FOR UPDATE',
    [id],
  );
  return result.rows[0] ?? null;
}

export async function getProductBasic(queryable, id) {
  const result = await queryable.query(
    'SELECT id, name, price, active FROM products WHERE id = $1',
    [id],
  );
  return result.rows[0] ?? null;
}

export async function getRecipeRow(queryable, id) {
  const result = await queryable.query('SELECT * FROM recipes WHERE id = $1', [id]);
  return result.rows[0] ?? null;
}

export async function lockRecipeRow(queryable, id) {
  const result = await queryable.query('SELECT * FROM recipes WHERE id = $1 FOR UPDATE', [id]);
  return result.rows[0] ?? null;
}

export async function listRecipeRows(queryable, productId) {
  const result = await queryable.query(
    `SELECT r.*, p.name AS approved_by_name
     FROM recipes r
     LEFT JOIN profiles p ON p.id = r.approved_by
     WHERE r.product_id = $1
     ORDER BY r.version DESC`,
    [productId],
  );
  return result.rows;
}

export async function listRecipeItems(queryable, recipeId) {
  const result = await queryable.query(
    `SELECT ri.id, ri.recipe_id, ri.ingredient_id, ri.qty_base, ri.unit,
            ri.approved_unit_cost, ri.approved_line_cost,
            i.name AS ingredient_name, i.base_unit, i.unit_cost AS current_unit_cost,
            i.purchase_price, i.is_free, i.active AS ingredient_active,
            i.updated_at AS ingredient_updated_at
     FROM recipe_items ri
     JOIN ingredients i ON i.id = ri.ingredient_id
     WHERE ri.recipe_id = $1
     ORDER BY i.name ASC, ri.ingredient_id ASC`,
    [recipeId],
  );
  return result.rows;
}

export async function listRecipeItemsForRecipes(queryable, recipeIds) {
  if (recipeIds.length === 0) return [];
  const result = await queryable.query(
    `SELECT ri.id, ri.recipe_id, ri.ingredient_id, ri.qty_base, ri.unit,
            ri.approved_unit_cost, ri.approved_line_cost,
            i.name AS ingredient_name, i.base_unit, i.unit_cost AS current_unit_cost,
            i.purchase_price, i.is_free, i.active AS ingredient_active,
            i.updated_at AS ingredient_updated_at
     FROM recipe_items ri
     JOIN ingredients i ON i.id = ri.ingredient_id
     WHERE ri.recipe_id = ANY($1::uuid[])
     ORDER BY ri.recipe_id, i.name ASC, ri.ingredient_id ASC`,
    [recipeIds],
  );
  return result.rows;
}

export async function listIngredientsByIds(queryable, ids) {
  if (ids.length === 0) return [];
  const result = await queryable.query(
    'SELECT * FROM ingredients WHERE id = ANY($1::uuid[]) ORDER BY id ASC',
    [ids],
  );
  return result.rows;
}

export async function lockIngredientsByIds(queryable, ids) {
  if (ids.length === 0) return [];
  const result = await queryable.query(
    'SELECT * FROM ingredients WHERE id = ANY($1::uuid[]) ORDER BY id ASC FOR SHARE',
    [ids],
  );
  return result.rows;
}

export async function listRecipeIngredientIds(queryable, recipeId) {
  const result = await queryable.query(
    'SELECT ingredient_id FROM recipe_items WHERE recipe_id = $1 ORDER BY ingredient_id ASC',
    [recipeId],
  );
  return result.rows.map((row) => row.ingredient_id);
}

export async function insertRecipe(queryable, recipe) {
  await queryable.query(
    `INSERT INTO recipes
       (id, product_id, version, status, yield_qty, revision, notes, created_by)
     VALUES ($1, $2, $3, 'DRAFT', $4, 1, $5, $6)`,
    [
      recipe.id,
      recipe.product_id,
      recipe.version,
      recipe.yield_qty,
      recipe.notes ?? null,
      recipe.created_by,
    ],
  );
}

export async function insertRecipeItems(queryable, recipeId, items) {
  for (const item of items) {
    await queryable.query(
      `INSERT INTO recipe_items (recipe_id, ingredient_id, qty_base, unit)
       VALUES ($1, $2, $3, $4)`,
      [recipeId, item.ingredient_id, item.qty_base, item.unit],
    );
  }
}

export async function deleteRecipeItems(queryable, recipeId) {
  await queryable.query('DELETE FROM recipe_items WHERE recipe_id = $1', [recipeId]);
}

export async function updateRecipeDraft(queryable, id, changes) {
  const params = [];
  const sets = [];

  if (Object.hasOwn(changes, 'yield_qty')) {
    params.push(changes.yield_qty);
    sets.push(`yield_qty = $${params.length}`);
  }
  if (Object.hasOwn(changes, 'notes')) {
    params.push(changes.notes);
    sets.push(`notes = $${params.length}`);
  }
  sets.push('revision = revision + 1');
  params.push(id);

  await queryable.query(
    `UPDATE recipes SET ${sets.join(', ')} WHERE id = $${params.length} AND status = 'DRAFT'`,
    params,
  );
}

export async function nextRecipeVersion(queryable, productId) {
  const result = await queryable.query(
    'SELECT COALESCE(MAX(version), 0) + 1 AS version FROM recipes WHERE product_id = $1',
    [productId],
  );
  return Number(result.rows[0].version);
}

export async function supersedeApprovedRecipes(queryable, productId, exceptId) {
  await queryable.query(
    `UPDATE recipes SET status = 'SUPERSEDED'
     WHERE product_id = $1 AND status = 'APPROVED' AND id <> $2`,
    [productId, exceptId],
  );
}

export async function markRecipeApproved(queryable, id, actorId) {
  const result = await queryable.query(
    `UPDATE recipes
     SET status = 'APPROVED', approved_by = $2, approved_at = now()
     WHERE id = $1 AND status = 'DRAFT'
     RETURNING *`,
    [id, actorId],
  );
  return result.rows[0] ?? null;
}

export async function updateApprovedItemCosts(queryable, recipeId, lines) {
  for (const line of lines) {
    await queryable.query(
      `UPDATE recipe_items
       SET approved_unit_cost = $2, approved_line_cost = $3
       WHERE id = $1 AND recipe_id = $4`,
      [line.id, line.unit_cost, line.line_cost, recipeId],
    );
  }
}

export async function getActiveCost(queryable, productId) {
  const result = await queryable.query(
    `SELECT * FROM product_cost_history
     WHERE product_id = $1 AND status = 'ACTIVE'
     ORDER BY effective_at DESC LIMIT 1`,
    [productId],
  );
  return result.rows[0] ?? null;
}

export async function supersedeActiveCost(queryable, productId) {
  await queryable.query(
    `UPDATE product_cost_history SET status = 'SUPERSEDED'
     WHERE product_id = $1 AND status = 'ACTIVE'`,
    [productId],
  );
}

export async function insertCostHistory(queryable, cost) {
  await queryable.query(
    `INSERT INTO product_cost_history
       (id, product_id, recipe_id, unit_cost, approved_by, status, reason, source_type)
     VALUES ($1, $2, $3, $4, $5, 'ACTIVE', $6, 'RECIPE')`,
    [cost.id, cost.product_id, cost.recipe_id, cost.unit_cost, cost.approved_by, cost.reason],
  );
}

export async function listCostHistory(queryable, productId) {
  const result = await queryable.query(
    `SELECT pch.*, p.name AS approved_by_name
     FROM product_cost_history pch
     LEFT JOIN profiles p ON p.id = pch.approved_by
     WHERE pch.product_id = $1
     ORDER BY pch.effective_at DESC, pch.id DESC`,
    [productId],
  );
  return result.rows;
}
