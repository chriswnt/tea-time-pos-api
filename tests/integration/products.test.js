import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createTestContext, DEMO_USERS } from '../support/testApp.js';

let ctx;
let counter = 0;

beforeAll(async () => {
  ctx = await createTestContext();
}, 120000);

afterAll(async () => {
  await ctx.close();
});

function owner() {
  return ctx.bearer(DEMO_USERS.owner);
}

function cashier() {
  return ctx.bearer(DEMO_USERS.cashier);
}

function finance() {
  return ctx.bearer(DEMO_USERS.finance);
}

async function createProduct(overrides = {}) {
  counter += 1;
  const payload = {
    name: `Produk Test ${counter}`,
    sku: `SKU-TEST-${counter}`,
    selling_price: 20000,
    size_ml: 250,
    ...overrides,
  };
  const response = await request(ctx.app)
    .post('/api/v1/products')
    .set('Authorization', owner())
    .send(payload);
  return { response, payload };
}

describe('product CRUD', () => {
  it('creates a product with a server-owned id', async () => {
    const { response, payload } = await createProduct({ name: 'Teh Jahe', sku: 'SKU-JAHE' });
    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({
      name: payload.name,
      sku: 'SKU-JAHE',
      selling_price: 20000,
      size_ml: 250,
      is_active: true,
      active_hpp: null,
    });
    expect(response.body.data.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(response.body.data.availability).toEqual({
      tracked: false,
      configured: false,
      qty_on_hand: null,
      available: null,
    });
  });

  it('rejects product writes from a cashier', async () => {
    const response = await request(ctx.app)
      .post('/api/v1/products')
      .set('Authorization', cashier())
      .send({ name: 'Tidak Boleh', selling_price: 10000 });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });

  it('rejects duplicate SKU with 409 DUPLICATE_SKU', async () => {
    const response = await request(ctx.app)
      .post('/api/v1/products')
      .set('Authorization', owner())
      .send({ name: 'Duplikat', sku: 'SKU-JAHE', selling_price: 10000 });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('DUPLICATE_SKU');
  });

  it('validates price and rejects mass assignment fields', async () => {
    const negative = await request(ctx.app)
      .post('/api/v1/products')
      .set('Authorization', owner())
      .send({ name: 'Negatif', selling_price: -1 });
    expect(negative.status).toBe(400);
    expect(negative.body.error.code).toBe('INVALID_REQUEST');
    expect(negative.body.error.details[0]).toMatchObject({ field: 'selling_price' });

    const massAssignment = await request(ctx.app)
      .post('/api/v1/products')
      .set('Authorization', owner())
      .send({ name: 'Mass Assign', selling_price: 10000, active_hpp: 5000 });
    expect(massAssignment.status).toBe(400);
    expect(massAssignment.body.error.code).toBe('INVALID_REQUEST');
  });

  it('lists only active products for cashiers and hides cost fields', async () => {
    const response = await request(ctx.app)
      .get('/api/v1/products')
      .query({ q: 'Original' })
      .set('Authorization', cashier());

    expect(response.status).toBe(200);
    expect(response.body.meta).toEqual({ page: 1, limit: 20, total: 1 });
    expect(Object.hasOwn(response.body.data[0], 'active_hpp')).toBe(false);
  });

  it('shows active HPP to owner and finance only', async () => {
    const ownerResponse = await request(ctx.app)
      .get('/api/v1/products')
      .query({ q: 'Original' })
      .set('Authorization', owner());
    expect(ownerResponse.body.data[0].active_hpp).toBe(7496);

    const financeResponse = await request(ctx.app)
      .get('/api/v1/products')
      .query({ q: 'Camomile' })
      .set('Authorization', finance());
    expect(financeResponse.body.data[0].active_hpp).toBe(8092);

    const cashierResponse = await request(ctx.app)
      .get('/api/v1/products')
      .query({ q: 'Camomile' })
      .set('Authorization', cashier());
    expect(Object.hasOwn(cashierResponse.body.data[0], 'active_hpp')).toBe(false);
  });

  it('updates whitelisted fields and persists them', async () => {
    const { response: created } = await createProduct();
    const id = created.body.data.id;

    const response = await request(ctx.app)
      .patch(`/api/v1/products/${id}`)
      .set('Authorization', owner())
      .send({ selling_price: 25000, description: 'Harga baru' });
    expect(response.status).toBe(200);
    expect(response.body.data.selling_price).toBe(25000);

    const stored = await ctx.db.query('SELECT price FROM products WHERE id = $1', [id]);
    expect(Number(stored.rows[0].price)).toBe(25000);

    const forbiddenField = await request(ctx.app)
      .patch(`/api/v1/products/${id}`)
      .set('Authorization', owner())
      .send({ active_hpp: 9000 });
    expect(forbiddenField.status).toBe(400);
    expect(forbiddenField.body.error.code).toBe('INVALID_REQUEST');
  });

  it('hides inactive products from cashiers but not owners', async () => {
    const { response: created, payload } = await createProduct();
    const id = created.body.data.id;

    await request(ctx.app)
      .patch(`/api/v1/products/${id}`)
      .set('Authorization', owner())
      .send({ is_active: false })
      .expect(200);

    const cashierList = await request(ctx.app)
      .get('/api/v1/products')
      .query({ q: payload.sku })
      .set('Authorization', cashier());
    expect(cashierList.body.meta.total).toBe(0);

    const ownerList = await request(ctx.app)
      .get('/api/v1/products')
      .query({ q: payload.sku })
      .set('Authorization', owner());
    expect(ownerList.body.meta.total).toBe(1);

    await request(ctx.app)
      .get(`/api/v1/products/${id}`)
      .set('Authorization', cashier())
      .expect(404);
    await request(ctx.app)
      .get(`/api/v1/products/${id}`)
      .set('Authorization', owner())
      .expect(200);
  });

  it('hard deletes an unreferenced product', async () => {
    const { response: created } = await createProduct();
    const id = created.body.data.id;

    const response = await request(ctx.app)
      .delete(`/api/v1/products/${id}`)
      .set('Authorization', owner());
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({ id, action: 'DELETED' });

    const stored = await ctx.db.query('SELECT count(*)::int AS count FROM products WHERE id = $1', [
      id,
    ]);
    expect(Number(stored.rows[0].count)).toBe(0);
  });

  it('deactivates a product referenced by history', async () => {
    const { response: created } = await createProduct();
    const id = created.body.data.id;
    await ctx.db.query(
      `INSERT INTO product_cost_history (product_id, unit_cost, status, source_type)
       VALUES ($1, $2, 'ACTIVE', 'LEGACY')`,
      [id, '7000'],
    );

    const response = await request(ctx.app)
      .delete(`/api/v1/products/${id}`)
      .set('Authorization', owner());
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({ id, action: 'DEACTIVATED' });

    const stored = await ctx.db.query('SELECT active FROM products WHERE id = $1', [id]);
    expect(stored.rows[0].active).toBe(false);
    const history = await ctx.db.query(
      'SELECT count(*)::int AS count FROM product_cost_history WHERE product_id = $1',
      [id],
    );
    expect(Number(history.rows[0].count)).toBe(1);
  });

  it('validates ids and keeps search parameterized', async () => {
    await request(ctx.app)
      .get('/api/v1/products/not-a-uuid')
      .set('Authorization', owner())
      .expect(400);

    const response = await request(ctx.app)
      .get('/api/v1/products')
      .query({ q: "' OR 1=1 --" })
      .set('Authorization', owner());
    expect(response.status).toBe(200);
    expect(response.body.meta.total).toBe(0);
  });

  it('enforces pagination bounds and unknown query fields', async () => {
    await request(ctx.app)
      .get('/api/v1/products')
      .query({ limit: 500 })
      .set('Authorization', owner())
      .expect(400);

    await request(ctx.app)
      .get('/api/v1/products')
      .query({ unexpected: 'x' })
      .set('Authorization', owner())
      .expect(400);
  });
});
