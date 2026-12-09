import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createTestContext, DEMO_USERS } from '../support/testApp.js';

let ctx;
let productId;
let ingredientA;
let ingredientB;
let recipeId;
let firstFingerprint;
let counter = 0;

beforeAll(async () => {
  ctx = await createTestContext();

  counter += 1;
  const product = await request(ctx.app)
    .post('/api/v1/products')
    .set('Authorization', ctx.bearer(DEMO_USERS.owner))
    .send({ name: `Produk HPP ${counter}`, sku: `HPP-${counter}`, selling_price: 30000 });
  productId = product.body.data.id;

  const createIngredient = async (name, price, packageQty, packageUnit) => {
    const response = await request(ctx.app)
      .post('/api/v1/ingredients')
      .set('Authorization', ctx.bearer(DEMO_USERS.owner))
      .send({
        name,
        type: 'RAW',
        base_unit: packageUnit,
        purchase_price: price,
        package_qty: packageQty,
        package_unit: packageUnit,
      });
    return response.body.data.id;
  };

  ingredientA = await createIngredient('Bahan A', 10000, 1000, 'ml');
  ingredientB = await createIngredient('Bahan B', 5000, 100, 'g');
}, 120000);

afterAll(async () => {
  await ctx.close();
});

function owner() {
  return ctx.bearer(DEMO_USERS.owner);
}

async function createProduct(name) {
  counter += 1;
  const response = await request(ctx.app)
    .post('/api/v1/products')
    .set('Authorization', owner())
    .send({ name, sku: `RECIPE-${counter}`, selling_price: 25000 });
  return response.body.data.id;
}

async function createIngredient(payload) {
  const response = await request(ctx.app)
    .post('/api/v1/ingredients')
    .set('Authorization', owner())
    .send({ type: 'RAW', ...payload });
  return response.body.data;
}

async function createRecipe(targetProductId, items, yieldQty = 1) {
  return request(ctx.app)
    .post(`/api/v1/products/${targetProductId}/recipes`)
    .set('Authorization', owner())
    .send({ yield_qty: yieldQty, items });
}

describe('recipe costing and approval', () => {
  it('creates a draft recipe with base-unit quantities', async () => {
    const response = await createRecipe(
      productId,
      [
        { ingredient_id: ingredientA, qty: 100, unit: 'ml' },
        { ingredient_id: ingredientB, qty: 20, unit: 'g' },
      ],
      2,
    );

    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({
      product_id: productId,
      version: 1,
      status: 'DRAFT',
      revision: 1,
      yield_qty: '2',
    });
    expect(response.body.data.items).toHaveLength(2);
    expect(response.body.data.items.map((item) => item.qty).sort()).toEqual(['100', '20']);
    expect(response.body.data.items.every((item) => item.approved_line_cost === null)).toBe(true);
    recipeId = response.body.data.id;
  });

  it('calculates decimal costs and rounds HPP once', async () => {
    const response = await request(ctx.app)
      .post(`/api/v1/recipes/${recipeId}/calculate`)
      .set('Authorization', owner());
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      proposed_hpp: 1000,
      total_cost: '2000',
      can_approve: true,
      rounding: 'HALF_UP',
      currency: 'IDR',
    });
    expect(response.body.data.issues).toEqual([]);
    expect(response.body.data.calculation_fingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(
      response.body.data.lines.map((line) => line.line_cost).sort((a, b) => a - b),
    ).toEqual(['1000', '1000']);
    firstFingerprint = response.body.data.calculation_fingerprint;
  });

  it('lists versions with role-safe access', async () => {
    const ownerList = await request(ctx.app)
      .get(`/api/v1/products/${productId}/recipes`)
      .set('Authorization', owner());
    expect(ownerList.status).toBe(200);
    expect(ownerList.body.data).toHaveLength(1);
    expect(ownerList.body.meta).toEqual({ product_id: productId, active_hpp: null });

    await request(ctx.app)
      .get(`/api/v1/products/${productId}/recipes`)
      .set('Authorization', ctx.bearer(DEMO_USERS.finance))
      .expect(200);

    await request(ctx.app)
      .get(`/api/v1/products/${productId}/recipes`)
      .set('Authorization', ctx.bearer(DEMO_USERS.cashier))
      .expect(403);
  });

  it('approves with revision and fingerprint, locking one active cost', async () => {
    const response = await request(ctx.app)
      .post(`/api/v1/recipes/${recipeId}/approve`)
      .set('Authorization', owner())
      .send({
        expected_revision: 1,
        proposed_hpp: 1000,
        expected_fingerprint: firstFingerprint,
        reason: 'Approval test',
      });

    expect(response.status).toBe(200);
    expect(response.body.data.recipe.status).toBe('APPROVED');
    expect(response.body.data.active_hpp).toBe(1000);
    expect(response.body.data.cost_version_id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );

    const costs = await ctx.db.query(
      "SELECT unit_cost, status FROM product_cost_history WHERE product_id = $1",
      [productId],
    );
    expect(costs.rows).toHaveLength(1);
    expect(Number(costs.rows[0].unit_cost)).toBe(1000);
    expect(costs.rows[0].status).toBe('ACTIVE');

    const product = await request(ctx.app)
      .get(`/api/v1/products/${productId}`)
      .set('Authorization', owner());
    expect(product.body.data.active_hpp).toBe(1000);
  });

  it('blocks edits and recalculation of an approved recipe', async () => {
    const patch = await request(ctx.app)
      .patch(`/api/v1/recipes/${recipeId}`)
      .set('Authorization', owner())
      .send({ yield_qty: 3 });
    expect(patch.status).toBe(409);
    expect(patch.body.error.code).toBe('INVALID_STATUS');

    const calculate = await request(ctx.app)
      .post(`/api/v1/recipes/${recipeId}/calculate`)
      .set('Authorization', owner());
    expect(calculate.status).toBe(409);
    expect(calculate.body.error.code).toBe('INVALID_STATUS');
  });

  it('replaces the active cost when a new version is approved', async () => {
    const created = await createRecipe(
      productId,
      [
        { ingredient_id: ingredientA, qty: 200, unit: 'ml' },
        { ingredient_id: ingredientB, qty: 20, unit: 'g' },
      ],
      1,
    );
    expect(created.status).toBe(201);
    expect(created.body.data.version).toBe(2);
    const secondId = created.body.data.id;

    const calculation = await request(ctx.app)
      .post(`/api/v1/recipes/${secondId}/calculate`)
      .set('Authorization', owner());
    expect(calculation.body.data.proposed_hpp).toBe(3000);

    const stale = await request(ctx.app)
      .post(`/api/v1/recipes/${secondId}/approve`)
      .set('Authorization', owner())
      .send({
        expected_revision: 1,
        proposed_hpp: 3000,
        expected_fingerprint: 'a'.repeat(64),
      });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');

    const activeAfterStale = await ctx.db.query(
      "SELECT count(*)::int AS count FROM product_cost_history WHERE product_id = $1 AND status = 'ACTIVE' AND unit_cost = 1000",
      [productId],
    );
    expect(Number(activeAfterStale.rows[0].count)).toBe(1);

    const approved = await request(ctx.app)
      .post(`/api/v1/recipes/${secondId}/approve`)
      .set('Authorization', owner())
      .send({
        expected_revision: 1,
        proposed_hpp: 3000,
        expected_fingerprint: calculation.body.data.calculation_fingerprint,
      });
    expect(approved.status).toBe(200);
    expect(approved.body.data.active_hpp).toBe(3000);

    const states = await ctx.db.query(
      'SELECT status, count(*)::int AS count FROM recipes WHERE product_id = $1 GROUP BY status ORDER BY status',
      [productId],
    );
    expect(states.rows).toEqual([
      { status: 'APPROVED', count: 1 },
      { status: 'SUPERSEDED', count: 1 },
    ]);

    const costs = await ctx.db.query(
      'SELECT status, count(*)::int AS count FROM product_cost_history WHERE product_id = $1 GROUP BY status ORDER BY status',
      [productId],
    );
    expect(costs.rows).toEqual([
      { status: 'ACTIVE', count: 1 },
      { status: 'SUPERSEDED', count: 1 },
    ]);

    const history = await request(ctx.app)
      .get(`/api/v1/products/${productId}/cost-history`)
      .set('Authorization', owner());
    expect(history.status).toBe(200);
    expect(history.body.meta.active_hpp).toBe(3000);
    expect(history.body.data).toHaveLength(2);
    expect(history.body.data[0]).toMatchObject({ status: 'ACTIVE', unit_cost: 3000 });
  });

  it('rejects a stale revision', async () => {
    const created = await createRecipe(
      productId,
      [{ ingredient_id: ingredientA, qty: 50, unit: 'ml' }],
      1,
    );
    const thirdId = created.body.data.id;

    await request(ctx.app)
      .patch(`/api/v1/recipes/${thirdId}`)
      .set('Authorization', owner())
      .send({ yield_qty: 2 })
      .expect(200);

    const stale = await request(ctx.app)
      .post(`/api/v1/recipes/${thirdId}/approve`)
      .set('Authorization', owner())
      .send({ expected_revision: 1 });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
  });

  it('blocks approval with an inactive ingredient and leaves no cost side effect', async () => {
    const targetProduct = await createProduct('Produk Bahan Nonaktif');
    const ingredient = await createIngredient({
      name: 'Bahan Nonaktif',
      base_unit: 'pcs',
      package_unit: 'pcs',
      purchase_price: 2000,
      package_qty: 1,
    });

    const created = await createRecipe(
      targetProduct,
      [{ ingredient_id: ingredient.id, qty: 1, unit: 'pcs' }],
      1,
    );
    expect(created.status).toBe(201);
    const targetRecipe = created.body.data.id;

    await request(ctx.app)
      .patch(`/api/v1/ingredients/${ingredient.id}`)
      .set('Authorization', owner())
      .send({ is_active: false })
      .expect(200);

    const calculation = await request(ctx.app)
      .post(`/api/v1/recipes/${targetRecipe}/calculate`)
      .set('Authorization', owner());
    expect(calculation.status).toBe(200);
    expect(calculation.body.data.can_approve).toBe(false);
    expect(calculation.body.data.issues[0].code).toBe('INGREDIENT_INACTIVE');

    const approval = await request(ctx.app)
      .post(`/api/v1/recipes/${targetRecipe}/approve`)
      .set('Authorization', owner())
      .send({ expected_revision: 1 });
    expect(approval.status).toBe(422);
    expect(approval.body.error.code).toBe('INCOMPLETE_COST');

    const costs = await ctx.db.query(
      'SELECT count(*)::int AS count FROM product_cost_history WHERE product_id = $1',
      [targetProduct],
    );
    expect(Number(costs.rows[0].count)).toBe(0);

    const inactiveCreate = await createRecipe(
      targetProduct,
      [{ ingredient_id: ingredient.id, qty: 1, unit: 'pcs' }],
      1,
    );
    expect(inactiveCreate.status).toBe(422);
    expect(inactiveCreate.body.error.code).toBe('INCOMPLETE_COST');
  });

  it('rejects duplicate ingredients in one recipe', async () => {
    const targetProduct = await createProduct('Produk Duplikat Bahan');
    const response = await createRecipe(
      targetProduct,
      [
        { ingredient_id: ingredientA, qty: 10, unit: 'ml' },
        { ingredient_id: ingredientA, qty: 20, unit: 'ml' },
      ],
      1,
    );
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_REQUEST');
  });

  it('converts kg to the ingredient base unit in recipe items', async () => {
    const targetProduct = await createProduct('Produk Konversi');
    const ingredient = await createIngredient({
      name: 'Bahan Kiloan Resep',
      base_unit: 'g',
      package_unit: 'kg',
      purchase_price: 16000,
      package_qty: 1,
    });

    const created = await createRecipe(
      targetProduct,
      [{ ingredient_id: ingredient.id, qty: 0.1, unit: 'kg' }],
      1,
    );
    expect(created.status).toBe(201);
    expect(created.body.data.items[0].qty).toBe('100');

    const calculation = await request(ctx.app)
      .post(`/api/v1/recipes/${created.body.data.id}/calculate`)
      .set('Authorization', owner());
    expect(calculation.body.data.lines[0]).toMatchObject({
      qty: '100',
      unit_cost: '16',
      line_cost: '1600',
    });
    expect(calculation.body.data.proposed_hpp).toBe(1600);
  });

  it('rejects an unsupported recipe unit conversion', async () => {
    const targetProduct = await createProduct('Produk Konversi Salah');
    const ingredient = await createIngredient({
      name: 'Bahan Volume',
      base_unit: 'ml',
      package_unit: 'ml',
      purchase_price: 5000,
      package_qty: 1000,
    });
    const response = await createRecipe(
      targetProduct,
      [{ ingredient_id: ingredient.id, qty: 5, unit: 'g' }],
      1,
    );
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('INVALID_CONVERSION');
  });

  it('denies approval to finance while allowing cost read', async () => {
    const created = await createRecipe(
      productId,
      [{ ingredient_id: ingredientA, qty: 10, unit: 'ml' }],
      1,
    );
    const finance = ctx.bearer(DEMO_USERS.finance);
    await request(ctx.app)
      .get(`/api/v1/products/${productId}/cost-history`)
      .set('Authorization', finance)
      .expect(200);

    const approval = await request(ctx.app)
      .post(`/api/v1/recipes/${created.body.data.id}/approve`)
      .set('Authorization', finance)
      .send({ expected_revision: 1 });
    expect(approval.status).toBe(403);
  });
});
