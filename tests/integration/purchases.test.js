import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createTestContext, DEMO_USERS } from '../support/testApp.js';
import { DEMO_IDS } from '../../database/seeds/demo.js';

let ctx;
let maduId;
let today;
let purchaseId;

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

function finance() {
  return ctx.bearer(DEMO_USERS.finance);
}

function cashier() {
  return ctx.bearer(DEMO_USERS.cashier);
}

async function createPurchase(body) {
  return request(ctx.app)
    .post('/api/v1/purchases')
    .set('Authorization', owner())
    .send({
      supplier: 'Pemasok A',
      date: today,
      items: [{ ingredient_id: maduId, qty: 2, unit: 'ml', unit_price: 10000 }],
      ...body,
    });
}

async function receive(id, key = randomUUID()) {
  return request(ctx.app)
    .post(`/api/v1/purchases/${id}/receive`)
    .set('Authorization', owner())
    .set('Idempotency-Key', key)
    .send({ date: today });
}

async function pay(id, body, key = randomUUID()) {
  return request(ctx.app)
    .post(`/api/v1/purchases/${id}/payments`)
    .set('Authorization', owner())
    .set('Idempotency-Key', key)
    .send({ date: today, ...body });
}

describe('purchases', () => {
  it('creates a draft with computed total and no stock or cash movement', async () => {
    const response = await createPurchase({});
    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({
      supplier: 'Pemasok A',
      total: 20000,
      receipt_status: 'DRAFT',
      payment_status: 'UNPAID',
    });
    expect(response.body.data.items[0]).toMatchObject({
      ingredient_id: maduId,
      qty: '2',
      qty_base: '2',
      unit_price: 10000,
      line_total: 20000,
    });
    expect(response.body.data.number).toMatch(/^PO-\d{8}-[0-9A-F]{8}$/);
    purchaseId = response.body.data.id;

    const balances = await ctx.db.query(
      'SELECT count(*)::int AS count FROM stock_balances WHERE ingredient_id = $1',
      [maduId],
    );
    expect(Number(balances.rows[0].count)).toBe(0);
    const cash = await ctx.db.query('SELECT count(*)::int AS count FROM cash_movements');
    expect(Number(cash.rows[0].count)).toBe(0);
  });

  it('lists and updates drafts before receipt', async () => {
    const list = await request(ctx.app)
      .get('/api/v1/purchases')
      .query({ q: 'Pemasok A', receipt_status: 'DRAFT' })
      .set('Authorization', owner());
    expect(list.status).toBe(200);
    expect(list.body.meta.total).toBe(1);
    expect(list.body.data[0]).toMatchObject({ total: 20000, item_count: 1 });

    await request(ctx.app)
      .get('/api/v1/purchases')
      .set('Authorization', cashier())
      .expect(403);
    await request(ctx.app)
      .get('/api/v1/purchases')
      .set('Authorization', finance())
      .expect(200);

    const patched = await request(ctx.app)
      .patch(`/api/v1/purchases/${purchaseId}`)
      .set('Authorization', owner())
      .send({
        items: [{ ingredient_id: maduId, qty: 3, unit: 'ml', unit_price: 10000 }],
      });
    expect(patched.status).toBe(200);
    expect(patched.body.data.total).toBe(30000);
    expect(patched.body.data.items[0].qty_base).toBe('3');
  });

  it('requires inventory to be enabled before receiving', async () => {
    const response = await receive(purchaseId);
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('INVENTORY_NOT_CONFIGURED');
  });

  it('receives goods exactly once and increases stock', async () => {
    await ctx.db.query("UPDATE business_settings SET inventory_mode = 'ENABLED' WHERE id = 1");
    await ctx.db.query(
      'INSERT INTO stock_balances (ingredient_id, qty_on_hand) VALUES ($1, 0)',
      [maduId],
    );

    const key = randomUUID();
    const received = await receive(purchaseId, key);
    expect(received.status).toBe(200);
    expect(received.body.data.receipt_status).toBe('RECEIVED');
    expect(received.body.data.payment_status).toBe('UNPAID');

    const balance = await ctx.db.query(
      'SELECT qty_on_hand FROM stock_balances WHERE ingredient_id = $1',
      [maduId],
    );
    expect(Number(balance.rows[0].qty_on_hand)).toBe(3);

    await receive(purchaseId, key);
    await receive(purchaseId, randomUUID());
    const movements = await ctx.db.query(
      "SELECT count(*)::int AS count FROM stock_movements WHERE source_id = $1 AND type = 'PURCHASE_RECEIPT'",
      [purchaseId],
    );
    expect(Number(movements.rows[0].count)).toBe(1);

    const patch = await request(ctx.app)
      .patch(`/api/v1/purchases/${purchaseId}`)
      .set('Authorization', owner())
      .send({ supplier: 'Baru' });
    expect(patch.status).toBe(409);
    expect(patch.body.error.code).toBe('INVALID_STATUS');
  });

  it('records a full payment once and keeps receipt status independent', async () => {
    const created = await createPurchase({
      supplier: 'Pemasok Bayar',
      items: [{ ingredient_id: maduId, qty: 1, unit: 'ml', unit_price: 5000 }],
    });
    const id = created.body.data.id;
    expect(created.body.data.total).toBe(5000);

    const unconfirmed = await pay(id, {
      account_id: DEMO_IDS.cashAccount,
      amount: 5000,
    });
    expect(unconfirmed.status).toBe(422);
    expect(unconfirmed.body.error.code).toBe('INVALID_BUSINESS_RULE');

    await ctx.db.query(
      'UPDATE cash_accounts SET opening_confirmed = true WHERE id = $1',
      [DEMO_IDS.cashAccount],
    );

    const partial = await pay(id, {
      account_id: DEMO_IDS.cashAccount,
      amount: 4000,
    });
    expect(partial.status).toBe(422);
    expect(partial.body.error.code).toBe('UNSUPPORTED_PARTIAL_PAYMENT');

    const key = randomUUID();
    const paid = await pay(
      id,
      { account_id: DEMO_IDS.cashAccount, amount: 5000, reference: 'TRF-1' },
      key,
    );
    expect(paid.status).toBe(200);
    expect(paid.body.data.payment_status).toBe('PAID');
    expect(paid.body.data.receipt_status).toBe('DRAFT');
    expect(paid.body.data.payments).toHaveLength(1);
    expect(paid.body.data.payments[0]).toMatchObject({
      amount: 5000,
      account_id: DEMO_IDS.cashAccount,
      reference: 'TRF-1',
      status: 'PAID',
    });

    const cash = await ctx.db.query(
      "SELECT amount_signed FROM cash_movements WHERE source_type = 'PURCHASE_PAYMENT'",
    );
    expect(cash.rows).toHaveLength(1);
    expect(Number(cash.rows[0].amount_signed)).toBe(-5000);

    await pay(id, { account_id: DEMO_IDS.cashAccount, amount: 5000 }, key);
    await pay(id, { account_id: DEMO_IDS.cashAccount, amount: 5000 }, randomUUID());
    const cashCount = await ctx.db.query(
      "SELECT count(*)::int AS count FROM cash_movements WHERE source_type = 'PURCHASE_PAYMENT'",
    );
    expect(Number(cashCount.rows[0].count)).toBe(1);

    const received = await receive(id);
    expect(received.status).toBe(200);
    expect(received.body.data).toMatchObject({
      receipt_status: 'RECEIVED',
      payment_status: 'PAID',
    });

    const balance = await ctx.db.query(
      'SELECT qty_on_hand FROM stock_balances WHERE ingredient_id = $1',
      [maduId],
    );
    expect(Number(balance.rows[0].qty_on_hand)).toBe(4);
  });

  it('converts purchase units to base units', async () => {
    const ingredient = await request(ctx.app)
      .post('/api/v1/ingredients')
      .set('Authorization', owner())
      .send({
        name: 'Bahan Purchase Kiloan',
        type: 'RAW',
        base_unit: 'g',
        purchase_price: 16000,
        package_qty: 1,
        package_unit: 'kg',
      });
    expect(ingredient.status).toBe(201);

    const purchase = await createPurchase({
      supplier: 'Pemasok Kiloan',
      items: [
        {
          ingredient_id: ingredient.body.data.id,
          qty: 1,
          unit: 'kg',
          unit_price: 20000,
        },
      ],
    });
    expect(purchase.status).toBe(201);
    expect(purchase.body.data.items[0]).toMatchObject({
      qty: '1',
      qty_base: '1000',
      line_total: 20000,
    });
  });

  it('requires an idempotency key for payment', async () => {
    const created = await createPurchase({ supplier: 'Pemasok Key' });
    const response = await request(ctx.app)
      .post(`/api/v1/purchases/${created.body.data.id}/payments`)
      .set('Authorization', owner())
      .send({
        account_id: DEMO_IDS.cashAccount,
        amount: 20000,
        date: today,
      });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_REQUEST');
  });
});
