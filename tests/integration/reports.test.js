import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createTestContext, DEMO_USERS } from '../support/testApp.js';
import { DEMO_IDS } from '../../database/seeds/demo.js';

let ctx;
let today;
let operasionalCategoryId;
let voidedSaleId;

beforeAll(async () => {
  ctx = await createTestContext();
  today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  const categories = await request(ctx.app)
    .get('/api/v1/expense-categories')
    .set('Authorization', ctx.bearer(DEMO_USERS.owner));
  operasionalCategoryId = categories.body.data.find(
    (category) => category.name === 'Operasional',
  ).id;

  const saleA = await checkout({
    items: [{ product_id: DEMO_IDS.camomile, qty: 2 }],
    ktm: true,
    payment_method: 'CASH',
    amount_received: 50000,
    expected_total: 32000,
  });
  voidedSaleId = saleA.body.data.id;

  await checkout({
    items: [{ product_id: DEMO_IDS.original, qty: 1 }],
    ktm: false,
    payment_method: 'CASH',
    amount_received: 15000,
    expected_total: 15000,
  });

  const voided = await request(ctx.app)
    .post(`/api/v1/sales/${voidedSaleId}/void`)
    .set('Authorization', owner())
    .set('Idempotency-Key', randomUUID())
    .send({ reason: 'Koreksi laporan', refund_confirmed: false });
  if (voided.status !== 200) {
    throw new Error(`void setup failed: ${voided.status} ${JSON.stringify(voided.body)}`);
  }

  const expense = await createExpense(50000, 'Sewa bulanan');
  await postExpense(expense.body.data.id);

  const reversedExpense = await createExpense(10000, 'Biaya batal');
  await postExpense(reversedExpense.body.data.id);
  const reversed = await reverseExpense(reversedExpense.body.data.id);
  if (reversed.status !== 200) {
    throw new Error(`expense reversal setup failed: ${JSON.stringify(reversed.body)}`);
  }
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

function addDays(dateString, days) {
  const [year, month, day] = dateString.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

async function checkout(body) {
  return request(ctx.app)
    .post('/api/v1/sales/checkout')
    .set('Authorization', owner())
    .set('Idempotency-Key', randomUUID())
    .send(body);
}

async function createExpense(amount, description) {
  return request(ctx.app)
    .post('/api/v1/expenses')
    .set('Authorization', owner())
    .send({
      category_id: operasionalCategoryId,
      description,
      amount,
      date: today,
    });
}

async function postExpense(id) {
  return request(ctx.app)
    .post(`/api/v1/expenses/${id}/post`)
    .set('Authorization', owner())
    .set('Idempotency-Key', randomUUID())
    .send({});
}

async function reverseExpense(id, reason = 'Reversal test') {
  return request(ctx.app)
    .post(`/api/v1/expenses/${id}/reverse`)
    .set('Authorization', owner())
    .set('Idempotency-Key', randomUUID())
    .send({ reason, date: today });
}

describe('sales and profit reports', () => {
  it('computes event-based sales totals after a void', async () => {
    const response = await request(ctx.app)
      .get('/api/v1/reports/sales')
      .query({ from: today, to: today })
      .set('Authorization', owner());

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      from: today,
      to: today,
      timezone: 'Asia/Jakarta',
      scope: 'SALES_LEDGER',
      costing_method: 'STANDARD',
      reversal_policy: 'EVENT_DATE',
      summary: {
        posted_count: 2,
        void_count: 1,
        transaction_count: 1,
        quantity_sold: 1,
        gross_sales: 15000,
        discount_total: 0,
        net_sales: 15000,
        total_hpp: 7496,
        gross_profit: 7504,
      },
    });

    const cash = response.body.data.payment_breakdown.find(
      (row) => row.payment_method === 'CASH',
    );
    expect(cash.amount).toBe(15000);

    const original = response.body.data.products.find((row) => row.name === 'Original');
    expect(original).toMatchObject({ qty: 1, net_sales: 15000 });

    const series = response.body.data.series.find((row) => row.date === today);
    expect(series).toMatchObject({ net_sales: 15000, transaction_count: 1 });

    await request(ctx.app)
      .get('/api/v1/reports/sales')
      .query({ from: today, to: today })
      .set('Authorization', finance())
      .expect(200);

    await request(ctx.app)
      .get('/api/v1/reports/sales')
      .query({ from: today, to: today })
      .set('Authorization', cashier())
      .expect(403);
  });

  it('computes profit and loss with expense reversals netted by event date', async () => {
    const response = await request(ctx.app)
      .get('/api/v1/reports/profit-loss')
      .query({ from: today, to: today })
      .set('Authorization', owner());

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      net_sales: 15000,
      cost_of_goods: 7496,
      gross_profit: 7504,
      operating_expenses: 50000,
      other_income: 0,
      other_expenses: 0,
      net_profit: -42496,
      scope: 'SALES_LEDGER_EXPENSES',
      costing_method: 'STANDARD',
    });
  });

  it('exports sales CSV with the same totals and safe headers', async () => {
    const response = await request(ctx.app)
      .get('/api/v1/reports/export')
      .query({ format: 'csv', report: 'sales', from: today, to: today })
      .set('Authorization', owner());

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('text/csv');
    expect(response.headers['content-disposition']).toContain('tea-time-sales');
    expect(response.text).toContain('Laporan Penjualan Tea Time');
    expect(response.text).toContain('Net sales,15000');
    expect(response.text).toContain('Original');
  });

  it('marks cash flow as unconfigured until an opening is confirmed', async () => {
    const response = await request(ctx.app)
      .get('/api/v1/reports/cash-flow')
      .query({ from: today, to: today })
      .set('Authorization', owner());

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      configuration_status: 'UNCONFIGURED',
      opening_balance: null,
      inflow: null,
      outflow: null,
      closing_balance: null,
      breakdown: [],
    });
  });

  it('computes cash flow from the ledger after configuration', async () => {
    await ctx.db.query(
      'UPDATE cash_accounts SET opening_confirmed = true WHERE id = $1',
      [DEMO_IDS.cashAccount],
    );
    await ctx.db.query(
      `INSERT INTO cash_movements
         (account_id, amount_signed, business_date, source_type, event_key, description, created_by)
       VALUES ($1, $2, $3, 'OPENING', 'test-opening-cash', 'Opening test', $4)`,
      [DEMO_IDS.cashAccount, 100000, addDays(today, -1), DEMO_IDS.owner],
    );

    const sale = await checkout({
      items: [{ product_id: DEMO_IDS.original, qty: 1 }],
      ktm: false,
      payment_method: 'CASH',
      amount_received: 15000,
      expected_total: 15000,
    });
    expect(sale.status).toBe(201);

    const response = await request(ctx.app)
      .get('/api/v1/reports/cash-flow')
      .query({ from: today, to: today })
      .set('Authorization', owner());

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      configuration_status: 'CONFIGURED',
      opening_balance: 100000,
      inflow: 15000,
      outflow: 0,
      closing_balance: 115000,
    });
    expect(response.body.data.breakdown[0]).toMatchObject({
      account_id: DEMO_IDS.cashAccount,
      opening_balance: 100000,
      inflow: 15000,
      outflow: 0,
      closing_balance: 115000,
    });
  });

  it('reports capital separately from revenue', async () => {
    const memberId = '00000000-0000-4000-8000-000000000801';
    await ctx.db.query('INSERT INTO members (id, name) VALUES ($1, $2)', [
      memberId,
      'Anggota Test',
    ]);
    await ctx.db.query(
      `INSERT INTO capital_contributions
         (member_id, amount, contribution_date, allocation_period, account_id, status, created_by)
       VALUES ($1, $2, $3, $4, $5, 'POSTED', $6)`,
      [memberId, 50000, today, today.slice(0, 7), DEMO_IDS.cashAccount, DEMO_IDS.owner],
    );

    const response = await request(ctx.app)
      .get('/api/v1/reports/capital')
      .query({ from: today, to: today })
      .set('Authorization', owner());
    expect(response.status).toBe(200);
    expect(response.body.data.total_contributions).toBe(50000);
    expect(response.body.data.by_member[0]).toMatchObject({
      member_id: memberId,
      member_name: 'Anggota Test',
      total_contributions: 50000,
      contribution_count: 1,
    });
    expect(response.body.data.scope).toBe('CAPITAL_CONTRIBUTIONS');
  });

  it('serves a role-safe dashboard and cashier own-scope dashboard', async () => {
    const ownerDashboard = await request(ctx.app)
      .get('/api/v1/dashboard')
      .query({ from: today, to: today })
      .set('Authorization', owner());
    expect(ownerDashboard.status).toBe(200);
    expect(ownerDashboard.body.data).toMatchObject({
      role_scope: 'ALL',
      summary: {
        posted_count: 3,
        void_count: 1,
        transaction_count: 2,
        quantity_sold: 2,
        net_sales: 30000,
        total_hpp: 14992,
        gross_profit: 15008,
      },
      expenses: { operating_expenses: 50000 },
      alerts: { inventory_mode: 'DISABLED', low_stock_count: null },
    });
    expect(ownerDashboard.body.data.top_products[0].name).toBe('Original');

    const cashierSale = await request(ctx.app)
      .post('/api/v1/sales/checkout')
      .set('Authorization', cashier())
      .set('Idempotency-Key', randomUUID())
      .send({
        items: [{ product_id: DEMO_IDS.original, qty: 1 }],
        ktm: false,
        payment_method: 'CASH',
        amount_received: 15000,
        expected_total: 15000,
      });
    expect(cashierSale.status).toBe(201);

    const cashierDashboard = await request(ctx.app)
      .get('/api/v1/dashboard')
      .query({ from: today, to: today })
      .set('Authorization', cashier());
    expect(cashierDashboard.status).toBe(200);
    expect(cashierDashboard.body.data).toMatchObject({
      role_scope: 'OWN',
      summary: {
        posted_count: 1,
        void_count: 0,
        transaction_count: 1,
        quantity_sold: 1,
        net_sales: 15000,
      },
    });
    expect(Object.hasOwn(cashierDashboard.body.data.summary, 'total_hpp')).toBe(false);
    expect(Object.hasOwn(cashierDashboard.body.data, 'expenses')).toBe(false);
  });

  it('validates report access, filters and export shape', async () => {
    const invalidRange = await request(ctx.app)
      .get('/api/v1/reports/sales')
      .query({ from: '2026-12-09', to: '2026-12-01' })
      .set('Authorization', owner());
    expect(invalidRange.status).toBe(400);
    expect(invalidRange.body.error.code).toBe('INVALID_DATE');

    const tooWide = await request(ctx.app)
      .get('/api/v1/reports/sales')
      .query({ from: '2024-01-01', to: '2026-12-09' })
      .set('Authorization', owner());
    expect(tooWide.status).toBe(400);

    await request(ctx.app)
      .get('/api/v1/reports/export')
      .query({ report: 'sales', from: today, to: today })
      .set('Authorization', owner())
      .expect(400);

    await request(ctx.app)
      .get('/api/v1/reports/export')
      .query({ format: 'csv', report: 'sales', from: today, to: today })
      .set('Authorization', cashier())
      .expect(403);

    const capitalCsv = await request(ctx.app)
      .get('/api/v1/reports/export')
      .query({ format: 'csv', report: 'capital', from: today, to: today })
      .set('Authorization', owner());
    expect(capitalCsv.status).toBe(200);
    expect(capitalCsv.text).toContain('Anggota Test');
  });
});
