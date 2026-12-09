import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createTestContext, DEMO_USERS } from '../support/testApp.js';
import { DEMO_IDS } from '../../database/seeds/demo.js';

let ctx;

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

async function checkout(body, { key = randomUUID(), token = owner() } = {}) {
  return request(ctx.app)
    .post('/api/v1/sales/checkout')
    .set('Authorization', token)
    .set('Idempotency-Key', key)
    .send(body);
}

async function saleCount() {
  const result = await ctx.db.query('SELECT count(*)::int AS count FROM sales');
  return Number(result.rows[0].count);
}

describe('POS checkout', () => {
  it('computes KTM totals, change, HPP and gross profit for 2 Camomile', async () => {
    const key = randomUUID();
    const body = {
      items: [{ product_id: DEMO_IDS.camomile, qty: 2 }],
      ktm: true,
      payment_method: 'CASH',
      amount_received: 50000,
      expected_total: 32000,
    };

    const response = await checkout(body, { key });
    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({
      invoice_no: expect.stringMatching(/^TT-\d{8}-0001$/),
      status: 'POSTED',
      subtotal: 36000,
      discount_total: 4000,
      total: 32000,
      payment_method: 'CASH',
      amount_received: 50000,
      change: 18000,
      ktm: true,
      total_hpp: 16184,
      gross_profit: 15816,
    });
    expect(response.body.data.items[0]).toMatchObject({
      product_id: DEMO_IDS.camomile,
      product_name: 'Susu Camomile',
      qty: 2,
      unit_price: 18000,
      discount: 4000,
      line_total: 32000,
      unit_cost: 8092,
    });

    const replay = await checkout(body, { key });
    expect(replay.status).toBe(200);
    expect(replay.body.data.id).toBe(response.body.data.id);

    const count = await ctx.db.query(
      'SELECT count(*)::int AS count FROM sale_items WHERE sale_id = $1',
      [response.body.data.id],
    );
    expect(Number(count.rows[0].count)).toBe(1);

    const conflict = await checkout(
      {
        ...body,
        items: [{ product_id: DEMO_IDS.camomile, qty: 1 }],
        expected_total: 16000,
      },
      { key },
    );
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('returns a cashier-safe projection without cost fields', async () => {
    const response = await checkout(
      {
        items: [{ product_id: DEMO_IDS.camomile, qty: 1 }],
        ktm: false,
        payment_method: 'CASH',
        amount_received: 20000,
        expected_total: 18000,
      },
      { token: cashier() },
    );

    expect(response.status).toBe(201);
    expect(response.body.data.change).toBe(2000);
    expect(Object.hasOwn(response.body.data, 'total_hpp')).toBe(false);
    expect(Object.hasOwn(response.body.data.items[0], 'unit_cost')).toBe(false);
  });

  it('applies KTM per bottle to mixed products', async () => {
    const withoutKtm = await checkout({
      items: [
        { product_id: DEMO_IDS.original, qty: 1 },
        { product_id: DEMO_IDS.camomile, qty: 1 },
      ],
      ktm: false,
      payment_method: 'CASH',
      amount_received: 33000,
      expected_total: 33000,
    });
    expect(withoutKtm.status).toBe(201);
    expect(withoutKtm.body.data.total).toBe(33000);

    const withKtm = await checkout({
      items: [
        { product_id: DEMO_IDS.original, qty: 1 },
        { product_id: DEMO_IDS.camomile, qty: 1 },
      ],
      ktm: true,
      payment_method: 'CASH',
      amount_received: 30000,
      expected_total: 29000,
    });
    expect(withKtm.status).toBe(201);
    expect(withKtm.body.data).toMatchObject({
      subtotal: 33000,
      discount_total: 4000,
      total: 29000,
      change: 1000,
    });
  });

  it('merges duplicate product lines deterministically', async () => {
    const response = await checkout({
      items: [
        { product_id: DEMO_IDS.camomile, qty: 1 },
        { product_id: DEMO_IDS.camomile, qty: 1 },
      ],
      ktm: true,
      payment_method: 'CASH',
      amount_received: 32000,
      expected_total: 32000,
    });
    expect(response.status).toBe(201);
    expect(response.body.data.items).toHaveLength(1);
    expect(response.body.data.items[0].qty).toBe(2);
    expect(response.body.data.subtotal).toBe(36000);
  });

  it('rejects insufficient cash without writing a sale', async () => {
    const before = await saleCount();
    const response = await checkout({
      items: [{ product_id: DEMO_IDS.camomile, qty: 2 }],
      ktm: true,
      payment_method: 'CASH',
      amount_received: 10000,
      expected_total: 32000,
    });
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('INSUFFICIENT_PAYMENT');
    expect(await saleCount()).toBe(before);
  });

  it('requires confirmation for QRIS and stores no cash change', async () => {
    const notConfirmed = await checkout({
      items: [{ product_id: DEMO_IDS.camomile, qty: 1 }],
      ktm: false,
      payment_method: 'QRIS',
      payment_confirmed: false,
      expected_total: 18000,
    });
    expect(notConfirmed.status).toBe(422);
    expect(notConfirmed.body.error.code).toBe('PAYMENT_NOT_CONFIRMED');

    const confirmed = await checkout({
      items: [{ product_id: DEMO_IDS.camomile, qty: 1 }],
      ktm: false,
      payment_method: 'QRIS',
      payment_confirmed: true,
      expected_total: 18000,
    });
    expect(confirmed.status).toBe(201);
    expect(confirmed.body.data.amount_received).toBeNull();
    expect(confirmed.body.data.change).toBeNull();
  });

  it('returns PRICE_CHANGED with a valid quote and no side effects', async () => {
    const before = await saleCount();
    const response = await checkout({
      items: [{ product_id: DEMO_IDS.camomile, qty: 2 }],
      ktm: true,
      payment_method: 'CASH',
      amount_received: 50000,
      expected_total: 30000,
    });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('PRICE_CHANGED');
    expect(response.body.error.details[0]).toMatchObject({
      field: 'expected_total',
      current_total: 32000,
    });
    expect(await saleCount()).toBe(before);
  });

  it('blocks products without an approved HPP', async () => {
    const product = await request(ctx.app)
      .post('/api/v1/products')
      .set('Authorization', owner())
      .send({ name: 'Produk Tanpa HPP', selling_price: 10000 });

    const response = await checkout({
      items: [{ product_id: product.body.data.id, qty: 1 }],
      ktm: false,
      payment_method: 'CASH',
      amount_received: 10000,
      expected_total: 10000,
    });
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('HPP_NOT_APPROVED');
  });

  it('tracks stock atomically when inventory is enabled', async () => {
    await ctx.db.query("UPDATE business_settings SET inventory_mode = 'ENABLED' WHERE id = 1");
    await ctx.db.query('UPDATE products SET inventory_enabled = true WHERE id = $1', [
      DEMO_IDS.valerian,
    ]);
    await ctx.db.query(
      'INSERT INTO stock_balances (product_id, qty_on_hand) VALUES ($1, $2)',
      [DEMO_IDS.valerian, 5],
    );

    try {
      const response = await checkout({
        items: [{ product_id: DEMO_IDS.valerian, qty: 2 }],
        ktm: false,
        payment_method: 'CASH',
        amount_received: 30000,
        expected_total: 30000,
      });
      expect(response.status).toBe(201);

      const balance = await ctx.db.query(
        'SELECT qty_on_hand FROM stock_balances WHERE product_id = $1',
        [DEMO_IDS.valerian],
      );
      expect(Number(balance.rows[0].qty_on_hand)).toBe(3);

      const movements = await ctx.db.query(
        "SELECT qty_delta, type FROM stock_movements WHERE product_id = $1 AND type = 'SALE'",
        [DEMO_IDS.valerian],
      );
      expect(movements.rows).toHaveLength(1);
      expect(Number(movements.rows[0].qty_delta)).toBe(-2);

      const insufficient = await checkout({
        items: [{ product_id: DEMO_IDS.valerian, qty: 10 }],
        ktm: false,
        payment_method: 'CASH',
        amount_received: 150000,
        expected_total: 150000,
      });
      expect(insufficient.status).toBe(409);
      expect(insufficient.body.error.code).toBe('INSUFFICIENT_STOCK');

      await ctx.db.query('UPDATE products SET inventory_enabled = true WHERE id = $1', [
        DEMO_IDS.original,
      ]);
      const unconfigured = await checkout({
        items: [{ product_id: DEMO_IDS.original, qty: 1 }],
        ktm: false,
        payment_method: 'CASH',
        amount_received: 15000,
        expected_total: 15000,
      });
      expect(unconfigured.status).toBe(422);
      expect(unconfigured.body.error.code).toBe('INVENTORY_NOT_CONFIGURED');
    } finally {
      await ctx.db.query("UPDATE business_settings SET inventory_mode = 'DISABLED' WHERE id = 1");
      await ctx.db.query(
        'UPDATE products SET inventory_enabled = false WHERE id = ANY($1::uuid[])',
        [[DEMO_IDS.valerian, DEMO_IDS.original]],
      );
    }
  });

  it('records cash inflow once when the cash module is configured', async () => {
    await ctx.db.query(
      "UPDATE cash_accounts SET opening_confirmed = true WHERE type = 'CASH'",
    );

    try {
      const key = randomUUID();
      const body = {
        items: [{ product_id: DEMO_IDS.original, qty: 1 }],
        ktm: false,
        payment_method: 'CASH',
        amount_received: 15000,
        expected_total: 15000,
      };
      const response = await checkout(body, { key });
      expect(response.status).toBe(201);

      const movements = await ctx.db.query(
        "SELECT amount_signed, source_type, source_id FROM cash_movements WHERE source_id = $1",
        [response.body.data.id],
      );
      expect(movements.rows).toHaveLength(1);
      expect(Number(movements.rows[0].amount_signed)).toBe(15000);
      expect(movements.rows[0].source_type).toBe('SALE');

      const replay = await checkout(body, { key });
      expect(replay.status).toBe(200);
      const count = await ctx.db.query(
        'SELECT count(*)::int AS count FROM cash_movements WHERE source_id = $1',
        [response.body.data.id],
      );
      expect(Number(count.rows[0].count)).toBe(1);
    } finally {
      await ctx.db.query(
        "UPDATE cash_accounts SET opening_confirmed = false WHERE type = 'CASH'",
      );
    }
  });

  it('rejects disabled payment methods and disabled KTM', async () => {
    await ctx.db.query("UPDATE business_settings SET payment_methods = '[\"CASH\"]'::jsonb WHERE id = 1");
    try {
      const disabledMethod = await checkout({
        items: [{ product_id: DEMO_IDS.camomile, qty: 1 }],
        ktm: false,
        payment_method: 'QRIS',
        payment_confirmed: true,
        expected_total: 18000,
      });
      expect(disabledMethod.status).toBe(422);
      expect(disabledMethod.body.error.code).toBe('INVALID_BUSINESS_RULE');
    } finally {
      await ctx.db.query(
        "UPDATE business_settings SET payment_methods = '[\"CASH\", \"QRIS\", \"TRANSFER\"]'::jsonb WHERE id = 1",
      );
    }

    await ctx.db.query('UPDATE business_settings SET ktm_enabled = false WHERE id = 1');
    try {
      const disabledKtm = await checkout({
        items: [{ product_id: DEMO_IDS.camomile, qty: 1 }],
        ktm: true,
        payment_method: 'CASH',
        amount_received: 20000,
        expected_total: 16000,
      });
      expect(disabledKtm.status).toBe(422);
      expect(disabledKtm.body.error.code).toBe('INVALID_BUSINESS_RULE');
    } finally {
      await ctx.db.query('UPDATE business_settings SET ktm_enabled = true WHERE id = 1');
    }
  });

  it('validates headers, payload and role', async () => {
    const body = {
      items: [{ product_id: DEMO_IDS.camomile, qty: 1 }],
      ktm: false,
      payment_method: 'CASH',
      amount_received: 18000,
      expected_total: 18000,
    };

    const noKey = await request(ctx.app)
      .post('/api/v1/sales/checkout')
      .set('Authorization', owner())
      .send(body);
    expect(noKey.status).toBe(400);
    expect(noKey.body.error.code).toBe('INVALID_REQUEST');

    const badKey = await request(ctx.app)
      .post('/api/v1/sales/checkout')
      .set('Authorization', owner())
      .set('Idempotency-Key', 'not-a-uuid')
      .send(body);
    expect(badKey.status).toBe(400);

    const zeroQty = await checkout({
      ...body,
      items: [{ product_id: DEMO_IDS.camomile, qty: 0 }],
    });
    expect(zeroQty.status).toBe(400);

    const missingExpected = await checkout({
      items: body.items,
      ktm: false,
      payment_method: 'CASH',
      amount_received: 18000,
    });
    expect(missingExpected.status).toBe(400);

    const finance = await checkpointFinance();
    expect(finance.status).toBe(403);
    expect(finance.body.error.code).toBe('FORBIDDEN');
  });

  it('rejects an inactive product', async () => {
    await ctx.db.query('UPDATE products SET active = false WHERE id = $1', [
      DEMO_IDS.original,
    ]);
    try {
      const response = await checkout({
        items: [{ product_id: DEMO_IDS.original, qty: 1 }],
        ktm: false,
        payment_method: 'CASH',
        amount_received: 15000,
        expected_total: 15000,
      });
      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('INVALID_STATUS');
    } finally {
      await ctx.db.query('UPDATE products SET active = true WHERE id = $1', [
        DEMO_IDS.original,
      ]);
    }
  });
});

async function checkpointFinance() {
  return request(ctx.app)
    .post('/api/v1/sales/checkout')
    .set('Authorization', ctx.bearer(DEMO_USERS.finance))
    .set('Idempotency-Key', randomUUID())
    .send({
      items: [{ product_id: DEMO_IDS.camomile, qty: 1 }],
      ktm: false,
      payment_method: 'CASH',
      amount_received: 18000,
      expected_total: 18000,
    });
}
