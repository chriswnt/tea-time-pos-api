import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createTestContext, DEMO_USERS } from '../support/testApp.js';
import { DEMO_IDS } from '../../database/seeds/demo.js';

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

function finance() {
  return ctx.bearer(DEMO_USERS.finance);
}

function cashier() {
  return ctx.bearer(DEMO_USERS.cashier);
}

async function createIngredient(overrides = {}) {
  counter += 1;
  const payload = {
    name: `Bahan Test ${counter}`,
    type: 'RAW',
    base_unit: 'ml',
    purchase_price: 43320,
    package_qty: 500,
    package_unit: 'ml',
    ...overrides,
  };
  const response = await request(ctx.app)
    .post('/api/v1/ingredients')
    .set('Authorization', owner())
    .send(payload);
  return { response, payload };
}

describe('ingredient master and unit cost', () => {
  it('computes 43320 / 500 ml = 86.64 per ml', async () => {
    const { response } = await createIngredient({ name: 'Madu', sku: undefined });
    expect(response.status).toBe(201);
    expect(response.body.data.unit_cost).toBe('86.64');
    expect(response.body.data.package_qty).toBe('500');
    expect(response.body.data.cost_status).toBe('CALCULATED');
  });

  it('rejects cross-dimension g to ml without a conversion factor', async () => {
    const { response } = await createIngredient({
      name: 'Susu Salah Satuan',
      base_unit: 'ml',
      package_unit: 'g',
      purchase_price: 16000,
      package_qty: 500,
    });
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('INVALID_CONVERSION');
  });

  it('supports explicit and known conversions', async () => {
    const known = await createIngredient({
      name: 'Susu Kiloan',
      base_unit: 'g',
      package_unit: 'kg',
      purchase_price: 16000,
      package_qty: 1,
    });
    expect(known.response.status).toBe(201);
    expect(known.response.body.data.unit_cost).toBe('16');

    const explicit = await createIngredient({
      name: 'Susu Konversi Khusus',
      base_unit: 'ml',
      package_unit: 'g',
      purchase_price: 16000,
      package_qty: 500,
      conversion_factor: 1,
    });
    expect(explicit.response.status).toBe(201);
    expect(explicit.response.body.data.unit_cost).toBe('32');
  });

  it('blocks accidental zero cost but allows an intentional free item', async () => {
    const blocked = await createIngredient({
      name: 'Air Tanpa Biaya',
      base_unit: 'ml',
      package_unit: 'ml',
      purchase_price: 0,
      package_qty: 1000,
    });
    expect(blocked.response.status).toBe(422);
    expect(blocked.response.body.error.code).toBe('INCOMPLETE_COST');

    const free = await createIngredient({
      name: 'Air Gratis',
      base_unit: 'ml',
      package_unit: 'ml',
      purchase_price: 0,
      package_qty: 1000,
      is_free: true,
    });
    expect(free.response.status).toBe(201);
    expect(free.response.body.data.unit_cost).toBe('0');
    expect(free.response.body.data.cost_status).toBe('FREE');
  });

  it('recalculates unit cost when the purchase price changes', async () => {
    const { response: created } = await createIngredient({ name: 'Madu Update' });
    const id = created.body.data.id;

    const response = await request(ctx.app)
      .patch(`/api/v1/ingredients/${id}`)
      .set('Authorization', owner())
      .send({ purchase_price: 48000 });
    expect(response.status).toBe(200);
    expect(response.body.data.unit_cost).toBe('96');

    const stored = await ctx.db.query('SELECT unit_cost FROM ingredients WHERE id = $1', [id]);
    expect(Number(stored.rows[0].unit_cost)).toBe(96);
  });

  it('enforces read/write permissions per role', async () => {
    await request(ctx.app)
      .get('/api/v1/ingredients')
      .set('Authorization', cashier())
      .expect(403);

    const financeRead = await request(ctx.app)
      .get('/api/v1/ingredients')
      .set('Authorization', finance());
    expect(financeRead.status).toBe(200);
    expect(financeRead.body.data.length).toBeGreaterThan(0);

    await request(ctx.app)
      .post('/api/v1/ingredients')
      .set('Authorization', finance())
      .send({
        name: 'Finance Write',
        type: 'RAW',
        base_unit: 'g',
        purchase_price: 1000,
        package_qty: 100,
        package_unit: 'g',
      })
      .expect(403);
  });

  it('validates decimal fields', async () => {
    const { response } = await createIngredient({ package_qty: 0 });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_REQUEST');
  });

  it('deletes unused ingredients and deactivates referenced ones', async () => {
    const unused = await createIngredient({ name: 'Bahan Tidak Dipakai' });
    const deleteUnused = await request(ctx.app)
      .delete(`/api/v1/ingredients/${unused.response.body.data.id}`)
      .set('Authorization', owner());
    expect(deleteUnused.status).toBe(200);
    expect(deleteUnused.body.data.action).toBe('DELETED');

    const referenced = await createIngredient({ name: 'Bahan Dipakai Resep' });
    const ingredientId = referenced.response.body.data.id;
    const recipeId = '00000000-0000-4000-8000-000000000701';
    await ctx.db.query(
      `INSERT INTO recipes (id, product_id, version, status, yield_qty, created_by)
       VALUES ($1, $2, 1, 'DRAFT', 1, $3)`,
      [recipeId, DEMO_IDS.original, DEMO_IDS.owner],
    );
    await ctx.db.query(
      `INSERT INTO recipe_items (recipe_id, ingredient_id, qty_base, unit)
       VALUES ($1, $2, 10, 'ml')`,
      [recipeId, ingredientId],
    );

    const baseUnitChange = await request(ctx.app)
      .patch(`/api/v1/ingredients/${ingredientId}`)
      .set('Authorization', owner())
      .send({ base_unit: 'pcs' });
    expect(baseUnitChange.status).toBe(409);
    expect(baseUnitChange.body.error.code).toBe('REFERENCE_CONFLICT');

    const deleteReferenced = await request(ctx.app)
      .delete(`/api/v1/ingredients/${ingredientId}`)
      .set('Authorization', owner());
    expect(deleteReferenced.status).toBe(200);
    expect(deleteReferenced.body.data.action).toBe('DEACTIVATED');
  });

  it('filters by type and paginates', async () => {
    const response = await request(ctx.app)
      .get('/api/v1/ingredients')
      .query({ type: 'PACKAGING', limit: 5 })
      .set('Authorization', owner());
    expect(response.status).toBe(200);
    expect(response.body.data.every((row) => row.type === 'PACKAGING')).toBe(true);
    expect(response.body.meta.limit).toBe(5);
  });
});
