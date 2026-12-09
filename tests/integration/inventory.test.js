import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createTestContext, DEMO_USERS } from '../support/testApp.js';
import { DEMO_IDS } from '../../database/seeds/demo.js';

let ctx;
let maduId;
let today;

beforeAll(async () => {
  ctx = await createTestContext();
  const ingredient = await ctx.db.query("SELECT id FROM ingredients WHERE name = 'Madu'");
  maduId = ingredient.rows[0].id;
  today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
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

async function adjust(body, { key = randomUUID(), token = owner() } = {}) {
  return request(ctx.app)
    .post('/api/v1/inventory/adjustments')
    .set('Authorization', token)
    .set('Idempotency-Key', key)
    .send(body);
}

describe('inventory', () => {
  it('does not fake stock while inventory is disabled', async () => {
    const response = await request(ctx.app)
      .get('/api/v1/inventory')
      .set('Authorization', owner());
    expect(response.status).toBe(200);
    expect(response.body.data.length).toBeGreaterThan(0);
    expect(response.body.data.every((row) => row.qty_on_hand === null)).toBe(true);
    expect(
      response.body.data.every((row) =>
        ['DISABLED', 'UNTRACKED'].includes(row.tracking_status),
      ),
    ).toBe(true);
  });

  it('shows tracked balances and availability by role', async () => {
    await ctx.db.query("UPDATE business_settings SET inventory_mode = 'ENABLED' WHERE id = 1");
    await ctx.db.query('UPDATE products SET inventory_enabled = true WHERE id = $1', [
      DEMO_IDS.original,
    ]);
    await ctx.db.query(
      'INSERT INTO stock_balances (ingredient_id, qty_on_hand) VALUES ($1, $2)',
      [maduId, 100],
    );
    await ctx.db.query(
      'INSERT INTO stock_balances (product_id, qty_on_hand) VALUES ($1, $2)',
      [DEMO_IDS.original, 2],
    );

    const ownerView = await request(ctx.app)
      .get('/api/v1/inventory')
      .query({ q: 'Madu', type: 'INGREDIENT' })
      .set('Authorization', owner());
    expect(ownerView.status).toBe(200);
    expect(ownerView.body.data[0]).toMatchObject({
      item_type: 'INGREDIENT',
      name: 'Madu',
      qty_on_hand: 100,
      tracking_status: 'TRACKED',
      availability: true,
    });

    const financeView = await request(ctx.app)
      .get('/api/v1/inventory')
      .query({ type: 'PRODUCT' })
      .set('Authorization', finance());
    expect(financeView.status).toBe(200);
    expect(financeView.body.data.length).toBeGreaterThan(0);

    const cashierView = await request(ctx.app)
      .get('/api/v1/inventory')
      .set('Authorization', cashier());
    expect(cashierView.status).toBe(200);
    expect(cashierView.body.data.every((row) => row.item_type === 'PRODUCT')).toBe(true);
    expect(
      cashierView.body.data.every((row) => !Object.hasOwn(row, 'qty_on_hand')),
    ).toBe(true);
    const original = cashierView.body.data.find((row) => row.id === DEMO_IDS.original);
    expect(original.availability).toBe(true);
  });

  it('supports low stock filtering for ingredients', async () => {
    await request(ctx.app)
      .patch(`/api/v1/ingredients/${maduId}`)
      .set('Authorization', owner())
      .send({ low_stock_threshold: 150 })
      .expect(200);

    const response = await request(ctx.app)
      .get('/api/v1/inventory')
      .query({ low_stock: 'true' })
      .set('Authorization', owner());
    expect(response.status).toBe(200);
    const madu = response.body.data.find((row) => row.id === maduId);
    expect(madu).toMatchObject({ low_stock: true, qty_on_hand: 100 });
  });

  it('adjusts stock atomically with version and idempotency guards', async () => {
    const key = randomUUID();
    const body = {
      item_type: 'INGREDIENT',
      item_id: maduId,
      actual_qty: 80,
      expected_qty: 100,
      reason: 'Stock opname',
    };

    const adjusted = await adjust(body, { key });
    expect(adjusted.status).toBe(200);
    expect(adjusted.body.data.movement).toMatchObject({
      item_type: 'INGREDIENT',
      item_name: 'Madu',
      qty_delta: '-20',
      type: 'ADJUSTMENT',
      reason: 'Stock opname',
    });
    expect(adjusted.body.data.balance.qty_on_hand).toBe(80);

    const replay = await adjust(body, { key });
    expect(replay.status).toBe(200);
    const movements = await ctx.db.query(
      "SELECT count(*)::int AS count FROM stock_movements WHERE type = 'ADJUSTMENT' AND ingredient_id = $1",
      [maduId],
    );
    expect(Number(movements.rows[0].count)).toBe(1);

    const stale = await adjust(
      {
        item_type: 'INGREDIENT',
        item_id: maduId,
        actual_qty: 70,
        expected_qty: 100,
        reason: 'Baseline lama',
      },
      { key: randomUUID() },
    );
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');

    const noChange = await adjust({
      item_type: 'INGREDIENT',
      item_id: maduId,
      actual_qty: 80,
      reason: 'Tidak berubah',
    });
    expect(noChange.status).toBe(422);
    expect(noChange.body.error.code).toBe('INVALID_BUSINESS_RULE');

    const forbidden = await adjust(body, { token: cashier() });
    expect(forbidden.status).toBe(403);

    const untrackedProduct = await adjust({
      item_type: 'PRODUCT',
      item_id: DEMO_IDS.camomile,
      actual_qty: 5,
      reason: 'Produk tanpa tracking',
    });
    expect(untrackedProduct.status).toBe(422);
    expect(untrackedProduct.body.error.code).toBe('INVALID_BUSINESS_RULE');
  });

  it('rejects adjustments while inventory is disabled', async () => {
    await ctx.db.query("UPDATE business_settings SET inventory_mode = 'DISABLED' WHERE id = 1");
    const response = await adjust({
      item_type: 'INGREDIENT',
      item_id: maduId,
      actual_qty: 90,
      reason: 'Inventory mati',
    });
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('INVENTORY_NOT_CONFIGURED');
    await ctx.db.query("UPDATE business_settings SET inventory_mode = 'ENABLED' WHERE id = 1");
  });

  it('lists immutable movements with filters', async () => {
    const response = await request(ctx.app)
      .get('/api/v1/inventory/movements')
      .query({
        item_type: 'INGREDIENT',
        item_id: maduId,
        from: today,
        to: today,
        type: 'ADJUSTMENT',
      })
      .set('Authorization', owner());
    expect(response.status).toBe(200);
    expect(response.body.meta.total).toBe(1);
    expect(response.body.data[0]).toMatchObject({
      item_name: 'Madu',
      qty_delta: '-20',
      type: 'ADJUSTMENT',
    });
    expect(response.body.data[0].actor.name).toBe('Owner Demo');

    await request(ctx.app)
      .get('/api/v1/inventory/movements')
      .set('Authorization', cashier())
      .expect(403);

    const invalidRange = await request(ctx.app)
      .get('/api/v1/inventory/movements')
      .query({ from: '2026-12-09', to: '2026-12-01' })
      .set('Authorization', owner());
    expect(invalidRange.status).toBe(400);
    expect(invalidRange.body.error.code).toBe('INVALID_DATE');
  });
});
