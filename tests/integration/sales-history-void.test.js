import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createTestContext, DEMO_USERS } from '../support/testApp.js';
import { DEMO_IDS } from '../../database/seeds/demo.js';

let ctx;
let ownerSale;
let cashierSale;
let qrisSale;

beforeAll(async () => {
  ctx = await createTestContext();

  ownerSale = await checkout({
    items: [{ product_id: DEMO_IDS.camomile, qty: 2 }],
    ktm: true,
    payment_method: 'CASH',
    amount_received: 50000,
    expected_total: 32000,
  });
  cashierSale = await checkout(
    {
      items: [{ product_id: DEMO_IDS.original, qty: 1 }],
      ktm: false,
      payment_method: 'CASH',
      amount_received: 15000,
      expected_total: 15000,
    },
    { token: cashier() },
  );
  qrisSale = await checkout({
    items: [{ product_id: DEMO_IDS.camomile, qty: 1 }],
    ktm: false,
    payment_method: 'QRIS',
    payment_confirmed: true,
    expected_total: 18000,
  });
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

async function checkout(body, { token = owner() } = {}) {
  return request(ctx.app)
    .post('/api/v1/sales/checkout')
    .set('Authorization', token)
    .set('Idempotency-Key', randomUUID())
    .send(body);
}

function todayJakarta() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

async function voidSale(saleId, body, { key = randomUUID(), token = owner() } = {}) {
  return request(ctx.app)
    .post(`/api/v1/sales/${saleId}/void`)
    .set('Authorization', token)
    .set('Idempotency-Key', key)
    .send(body);
}

describe('sales history and detail', () => {
  it('returns all sales to owner and finance with cost projections', async () => {
    const ownerList = await request(ctx.app)
      .get('/api/v1/sales')
      .set('Authorization', owner());
    expect(ownerList.status).toBe(200);
    expect(ownerList.body.meta.total).toBe(3);
    expect(ownerList.body.data[0]).toHaveProperty('total_hpp');

    const financeList = await request(ctx.app)
      .get('/api/v1/sales')
      .set('Authorization', finance());
    expect(financeList.status).toBe(200);
    expect(financeList.body.meta.total).toBe(3);
    expect(financeList.body.data[0]).toHaveProperty('total_hpp');
  });

  it('restricts cashier to own sales and hides HPP', async () => {
    const response = await request(ctx.app)
      .get('/api/v1/sales')
      .query({ cashier_id: DEMO_USERS.owner.id })
      .set('Authorization', cashier());

    expect(response.status).toBe(200);
    expect(response.body.meta.total).toBe(1);
    expect(response.body.data[0].id).toBe(cashierSale.body.data.id);
    expect(Object.hasOwn(response.body.data[0], 'total_hpp')).toBe(false);
  });

  it('filters by invoice, status, payment method and business date', async () => {
    const byInvoice = await request(ctx.app)
      .get('/api/v1/sales')
      .query({ q: ownerSale.body.data.invoice_no })
      .set('Authorization', owner());
    expect(byInvoice.body.meta.total).toBe(1);
    expect(byInvoice.body.data[0].id).toBe(ownerSale.body.data.id);

    const byPayment = await request(ctx.app)
      .get('/api/v1/sales')
      .query({ payment_method: 'QRIS' })
      .set('Authorization', owner());
    expect(byPayment.body.meta.total).toBe(1);
    expect(byPayment.body.data[0].id).toBe(qrisSale.body.data.id);

    const byDate = await request(ctx.app)
      .get('/api/v1/sales')
      .query({ from: todayJakarta(), to: todayJakarta() })
      .set('Authorization', owner());
    expect(byDate.status).toBe(200);
    expect(byDate.body.meta.total).toBe(3);

    const posted = await request(ctx.app)
      .get('/api/v1/sales')
      .query({ status: 'POSTED', limit: 1 })
      .set('Authorization', owner());
    expect(posted.body.meta).toEqual({ page: 1, limit: 1, total: 3 });
    expect(posted.body.data).toHaveLength(1);
  });

  it('validates date range and query fields', async () => {
    const invalidRange = await request(ctx.app)
      .get('/api/v1/sales')
      .query({ from: '2026-12-09', to: '2026-12-01' })
      .set('Authorization', owner());
    expect(invalidRange.status).toBe(400);
    expect(invalidRange.body.error.code).toBe('INVALID_DATE');

    const invalidDate = await request(ctx.app)
      .get('/api/v1/sales')
      .query({ from: '2026-02-30' })
      .set('Authorization', owner());
    expect(invalidDate.status).toBe(400);
  });

  it('returns owner detail with HPP and cashier-safe own detail', async () => {
    const ownerDetail = await request(ctx.app)
      .get(`/api/v1/sales/${ownerSale.body.data.id}`)
      .set('Authorization', owner());
    expect(ownerDetail.status).toBe(200);
    expect(ownerDetail.body.data).toMatchObject({
      total: 32000,
      total_hpp: 16184,
      gross_profit: 15816,
    });
    expect(ownerDetail.body.data.items[0].unit_cost).toBe(8092);

    const cashierDetail = await request(ctx.app)
      .get(`/api/v1/sales/${cashierSale.body.data.id}`)
      .set('Authorization', cashier());
    expect(cashierDetail.status).toBe(200);
    expect(Object.hasOwn(cashierDetail.body.data, 'total_hpp')).toBe(false);
    expect(Object.hasOwn(cashierDetail.body.data.items[0], 'unit_cost')).toBe(false);
    expect(cashierDetail.body.data.void).toBeNull();

    await request(ctx.app)
      .get(`/api/v1/sales/${ownerSale.body.data.id}`)
      .set('Authorization', cashier())
      .expect(404);

    await request(ctx.app)
      .get('/api/v1/sales/00000000-0000-4000-8000-000000000999')
      .set('Authorization', owner())
      .expect(404);
  });
});

describe('sale void', () => {
  it('reverses cash and stock exactly once with an idempotent replay', async () => {
    await ctx.db.query("UPDATE business_settings SET inventory_mode = 'ENABLED' WHERE id = 1");
    await ctx.db.query('UPDATE products SET inventory_enabled = true WHERE id = $1', [
      DEMO_IDS.camomile,
    ]);
    await ctx.db.query(
      'INSERT INTO stock_balances (product_id, qty_on_hand) VALUES ($1, $2)',
      [DEMO_IDS.camomile, 10],
    );
    await ctx.db.query(
      "UPDATE cash_accounts SET opening_confirmed = true WHERE type = 'CASH'",
    );

    try {
      const sale = await checkout({
        items: [{ product_id: DEMO_IDS.camomile, qty: 2 }],
        ktm: true,
        payment_method: 'CASH',
        amount_received: 50000,
        expected_total: 32000,
      });
      expect(sale.status).toBe(201);
      const saleId = sale.body.data.id;
      const itemId = sale.body.data.items[0].id;

      const balanceAfterSale = await ctx.db.query(
        'SELECT qty_on_hand FROM stock_balances WHERE product_id = $1',
        [DEMO_IDS.camomile],
      );
      expect(Number(balanceAfterSale.rows[0].qty_on_hand)).toBe(8);

      const key = randomUUID();
      const body = {
        reason: 'Salah input',
        return_items: [{ sale_item_id: itemId, qty_good_returned: 2 }],
        refund_confirmed: true,
      };

      const voided = await voidSale(saleId, body, { key });
      expect(voided.status).toBe(200);
      expect(voided.body.data.status).toBe('VOID');
      expect(voided.body.data.void).toMatchObject({
        sale_id: saleId,
        reason: 'Salah input',
        refund_amount: 32000,
      });
      expect(voided.body.data.void.return_details).toEqual(body.return_items);

      const replay = await voidSale(saleId, body, { key });
      expect(replay.status).toBe(200);
      expect(replay.body.data.void.id).toBe(voided.body.data.void.id);

      const differentKey = await voidSale(saleId, body, { key: randomUUID() });
      expect(differentKey.status).toBe(200);
      expect(differentKey.body.data.void.id).toBe(voided.body.data.void.id);

      const balanceAfterVoid = await ctx.db.query(
        'SELECT qty_on_hand FROM stock_balances WHERE product_id = $1',
        [DEMO_IDS.camomile],
      );
      expect(Number(balanceAfterVoid.rows[0].qty_on_hand)).toBe(10);

      const cashMovements = await ctx.db.query(
        'SELECT amount_signed FROM cash_movements WHERE source_id = $1 OR source_id = $2 ORDER BY amount_signed',
        [saleId, voided.body.data.void.id],
      );
      expect(cashMovements.rows.map((row) => Number(row.amount_signed))).toEqual([
        -32000, 32000,
      ]);

      const voids = await ctx.db.query(
        'SELECT count(*)::int AS count FROM sale_voids WHERE sale_id = $1',
        [saleId],
      );
      expect(Number(voids.rows[0].count)).toBe(1);

      const returns = await ctx.db.query(
        "SELECT qty_delta FROM stock_movements WHERE source_id = $1 AND type = 'RETURN'",
        [voided.body.data.void.id],
      );
      expect(returns.rows).toHaveLength(1);
      expect(Number(returns.rows[0].qty_delta)).toBe(2);
    } finally {
      await ctx.db.query("UPDATE business_settings SET inventory_mode = 'DISABLED' WHERE id = 1");
      await ctx.db.query('UPDATE products SET inventory_enabled = false WHERE id = $1', [
        DEMO_IDS.camomile,
      ]);
      await ctx.db.query(
        "UPDATE cash_accounts SET opening_confirmed = false WHERE type = 'CASH'",
      );
    }
  });

  it('validates quantities, status and permissions without side effects', async () => {
    await ctx.db.query("UPDATE business_settings SET inventory_mode = 'ENABLED' WHERE id = 1");
    await ctx.db.query('UPDATE products SET inventory_enabled = true WHERE id = $1', [
      DEMO_IDS.camomile,
    ]);
    await ctx.db.query(
      'UPDATE stock_balances SET qty_on_hand = 10 WHERE product_id = $1',
      [DEMO_IDS.camomile],
    );

    try {
      const sale = await checkout({
        items: [{ product_id: DEMO_IDS.camomile, qty: 1 }],
        ktm: false,
        payment_method: 'CASH',
        amount_received: 18000,
        expected_total: 18000,
      });
      const saleId = sale.body.data.id;
      const itemId = sale.body.data.items[0].id;

      const tooMany = await voidSale(saleId, {
        reason: 'Retur melebihi',
        return_items: [{ sale_item_id: itemId, qty_good_returned: 99 }],
        refund_confirmed: false,
      });
      expect(tooMany.status).toBe(400);
      expect(tooMany.body.error.code).toBe('INVALID_REQUEST');

      const missingReason = await voidSale(saleId, {
        return_items: [],
        refund_confirmed: false,
      });
      expect(missingReason.status).toBe(400);

      const missingKey = await request(ctx.app)
        .post(`/api/v1/sales/${saleId}/void`)
        .set('Authorization', owner())
        .send({ reason: 'Tanpa key', refund_confirmed: false });
      expect(missingKey.status).toBe(400);

      await voidSale(
        saleId,
        { reason: 'Bukan owner', refund_confirmed: false },
        { token: finance() },
      ).then((response) => {
        expect(response.status).toBe(403);
      });
      await voidSale(
        saleId,
        { reason: 'Bukan owner', refund_confirmed: false },
        { token: cashier() },
      ).then((response) => {
        expect(response.status).toBe(403);
      });

      await ctx.db.query("UPDATE business_settings SET inventory_mode = 'DISABLED' WHERE id = 1");
      const inventoryDisabled = await voidSale(saleId, {
        reason: 'Stok mati',
        return_items: [{ sale_item_id: itemId, qty_good_returned: 1 }],
        refund_confirmed: false,
      });
      expect(inventoryDisabled.status).toBe(422);
      expect(inventoryDisabled.body.error.code).toBe('INVALID_BUSINESS_RULE');

      const status = await ctx.db.query('SELECT status FROM sales WHERE id = $1', [saleId]);
      expect(status.rows[0].status).toBe('POSTED');
    } finally {
      await ctx.db.query("UPDATE business_settings SET inventory_mode = 'DISABLED' WHERE id = 1");
      await ctx.db.query('UPDATE products SET inventory_enabled = false WHERE id = $1', [
        DEMO_IDS.camomile,
      ]);
    }
  });

  it('requires a refund account when cash is refunded without a configured account', async () => {
    const sale = await checkout({
      items: [{ product_id: DEMO_IDS.camomile, qty: 1 }],
      ktm: false,
      payment_method: 'CASH',
      amount_received: 18000,
      expected_total: 18000,
    });

    const response = await voidSale(sale.body.data.id, {
      reason: 'Refund tanpa akun',
      refund_confirmed: true,
    });
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('INVALID_BUSINESS_RULE');
  });
});
