import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createTestContext, DEMO_USERS } from '../support/testApp.js';

let ctx;
let productId;
let ingredientId;
let recipeId;

beforeAll(async () => {
  ctx = await createTestContext();

  const product = await request(ctx.app)
    .post('/api/v1/products')
    .set('Authorization', ctx.bearer(DEMO_USERS.owner))
    .send({ name: 'Produk Produksi', sku: 'PROD-PROD', selling_price: 30000 });
  productId = product.body.data.id;

  const ingredient = await request(ctx.app)
    .post('/api/v1/ingredients')
    .set('Authorization', ctx.bearer(DEMO_USERS.owner))
    .send({
      name: 'Bahan Produksi',
      type: 'RAW',
      base_unit: 'ml',
      purchase_price: 10000,
      package_qty: 1000,
      package_unit: 'ml',
    });
  ingredientId = ingredient.body.data.id;

  const recipe = await request(ctx.app)
    .post(`/api/v1/products/${productId}/recipes`)
    .set('Authorization', ctx.bearer(DEMO_USERS.owner))
    .send({
      yield_qty: 1,
      items: [{ ingredient_id: ingredientId, qty: 100, unit: 'ml' }],
    });
  recipeId = recipe.body.data.id;

  const calculated = await request(ctx.app)
    .post(`/api/v1/recipes/${recipeId}/calculate`)
    .set('Authorization', ctx.bearer(DEMO_USERS.owner));
  const approved = await request(ctx.app)
    .post(`/api/v1/recipes/${recipeId}/approve`)
    .set('Authorization', ctx.bearer(DEMO_USERS.owner))
    .send({
      expected_revision: 1,
      proposed_hpp: 1000,
      expected_fingerprint: calculated.body.data.calculation_fingerprint,
    });
  if (approved.status !== 200) {
    throw new Error(`recipe approval setup failed: ${JSON.stringify(approved.body)}`);
  }

  await request(ctx.app)
    .patch(`/api/v1/products/${productId}`)
    .set('Authorization', ctx.bearer(DEMO_USERS.owner))
    .send({ inventory_enabled: true })
    .expect(200);

  await ctx.db.query("UPDATE business_settings SET inventory_mode = 'ENABLED' WHERE id = 1");
  await ctx.db.query(
    'INSERT INTO stock_balances (ingredient_id, qty_on_hand) VALUES ($1, 1000)',
    [ingredientId],
  );
}, 120000);

afterAll(async () => {
  await ctx.close();
});

function owner() {
  return ctx.bearer(DEMO_USERS.owner);
}

async function createBatch(body) {
  return request(ctx.app)
    .post('/api/v1/production')
    .set('Authorization', owner())
    .send({
      product_id: productId,
      recipe_id: recipeId,
      target_qty: 10,
      items: [{ ingredient_id: ingredientId, qty_used: 100, unit: 'ml' }],
      qty_good: 10,
      qty_waste: 0,
      ...body,
    });
}

async function postBatch(id, key = randomUUID()) {
  return request(ctx.app)
    .post(`/api/v1/production/${id}/post`)
    .set('Authorization', owner())
    .set('Idempotency-Key', key)
    .send({});
}

describe('production', () => {
  let batchId;

  it('creates a draft batch with actual ingredients', async () => {
    const response = await createBatch({});
    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({
      product_id: productId,
      recipe_id: recipeId,
      target_qty: 10,
      qty_good: 10,
      qty_waste: 0,
      status: 'DRAFT',
      total_cost: null,
    });
    expect(response.body.data.items[0]).toMatchObject({
      ingredient_id: ingredientId,
      qty_used: '100',
      unit: 'ml',
      cost_snapshot: '10',
    });
    expect(response.body.data.batch_no).toMatch(/^PB-\d{8}-[0-9A-F]{8}$/);
    batchId = response.body.data.id;

    await request(ctx.app)
      .get('/api/v1/production')
      .set('Authorization', ctx.bearer(DEMO_USERS.finance))
      .expect(403);
    await request(ctx.app)
      .get('/api/v1/production')
      .set('Authorization', ctx.bearer(DEMO_USERS.cashier))
      .expect(403);
  });

  it('derives draft ingredients from an approved recipe when omitted', async () => {
    const response = await createBatch({
      target_qty: 5,
      qty_good: 5,
      items: undefined,
    });
    expect(response.status).toBe(201);
    expect(response.body.data.items[0].qty_used).toBe('500');
  });

  it('lists and updates drafts only', async () => {
    const list = await request(ctx.app)
      .get('/api/v1/production')
      .query({ status: 'DRAFT' })
      .set('Authorization', owner());
    expect(list.status).toBe(200);
    expect(list.body.meta.total).toBeGreaterThanOrEqual(2);

    const patched = await request(ctx.app)
      .patch(`/api/v1/production/${batchId}`)
      .set('Authorization', owner())
      .send({ qty_waste: 1, notes: 'Satu rusak' });
    expect(patched.status).toBe(200);
    expect(patched.body.data.qty_waste).toBe(1);
  });

  it('posts atomically, deducts materials and adds finished goods once', async () => {
    const key = randomUUID();
    const posted = await postBatch(batchId, key);
    expect(posted.status).toBe(200);
    expect(posted.body.data).toMatchObject({
      status: 'POSTED',
      qty_good: 10,
      total_cost: '1000',
    });

    const ingredientBalance = await ctx.db.query(
      'SELECT qty_on_hand FROM stock_balances WHERE ingredient_id = $1',
      [ingredientId],
    );
    expect(Number(ingredientBalance.rows[0].qty_on_hand)).toBe(900);

    const productBalance = await ctx.db.query(
      'SELECT qty_on_hand FROM stock_balances WHERE product_id = $1',
      [productId],
    );
    expect(Number(productBalance.rows[0].qty_on_hand)).toBe(10);

    const movements = await ctx.db.query(
      "SELECT type, qty_delta FROM stock_movements WHERE source_id = $1 ORDER BY type",
      [batchId],
    );
    expect(
      movements.rows.map((row) => [row.type, Number(row.qty_delta)]),
    ).toEqual([
      ['PRODUCTION_INPUT', -100],
      ['PRODUCTION_OUTPUT', 10],
    ]);

    await postBatch(batchId, key);
    await postBatch(batchId, randomUUID());
    const counts = await ctx.db.query(
      'SELECT count(*)::int AS count FROM stock_movements WHERE source_id = $1',
      [batchId],
    );
    expect(Number(counts.rows[0].count)).toBe(2);

    const patch = await request(ctx.app)
      .patch(`/api/v1/production/${batchId}`)
      .set('Authorization', owner())
      .send({ qty_waste: 2 });
    expect(patch.status).toBe(409);
    expect(patch.body.error.code).toBe('INVALID_STATUS');
  });

  it('rolls back insufficient material and rejects no-good batches', async () => {
    const insufficient = await createBatch({
      items: [{ ingredient_id: ingredientId, qty_used: 2000, unit: 'ml' }],
      qty_good: 5,
    });
    const failedPost = await postBatch(insufficient.body.data.id);
    expect(failedPost.status).toBe(409);
    expect(failedPost.body.error.code).toBe('INSUFFICIENT_STOCK');

    const balance = await ctx.db.query(
      'SELECT qty_on_hand FROM stock_balances WHERE ingredient_id = $1',
      [ingredientId],
    );
    expect(Number(balance.rows[0].qty_on_hand)).toBe(900);

    const noGood = await createBatch({ qty_good: 0, qty_waste: 10 });
    const noGoodPost = await postBatch(noGood.body.data.id);
    expect(noGoodPost.status).toBe(422);
    expect(noGoodPost.body.error.code).toBe('INVALID_BUSINESS_RULE');

    const movements = await ctx.db.query(
      'SELECT count(*)::int AS count FROM stock_movements WHERE source_id = $1',
      [noGood.body.data.id],
    );
    expect(Number(movements.rows[0].count)).toBe(0);
  });

  it('requires an idempotency key for posting', async () => {
    const draft = await createBatch({ target_qty: 1, qty_good: 1 });
    const response = await request(ctx.app)
      .post(`/api/v1/production/${draft.body.data.id}/post`)
      .set('Authorization', owner())
      .send({});
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_REQUEST');
  });
});
