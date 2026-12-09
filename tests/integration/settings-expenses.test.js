import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createTestContext, DEMO_USERS } from '../support/testApp.js';
import { DEMO_IDS } from '../../database/seeds/demo.js';

let ctx;
let operasionalCategoryId;

beforeAll(async () => {
  ctx = await createTestContext();
  const categories = await request(ctx.app)
    .get('/api/v1/expense-categories')
    .set('Authorization', ctx.bearer(DEMO_USERS.owner));
  operasionalCategoryId = categories.body.data.find(
    (category) => category.name === 'Operasional',
  ).id;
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

function todayJakarta() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

async function createExpense(body, { token = owner() } = {}) {
  return request(ctx.app)
    .post('/api/v1/expenses')
    .set('Authorization', token)
    .send({
      category_id: operasionalCategoryId,
      description: 'Beli gas',
      amount: 50000,
      date: todayJakarta(),
      ...body,
    });
}

async function postExpense(id, { key = randomUUID(), token = owner(), body = {} } = {}) {
  return request(ctx.app)
    .post(`/api/v1/expenses/${id}/post`)
    .set('Authorization', token)
    .set('Idempotency-Key', key)
    .send(body);
}

async function reverseExpense(
  id,
  { key = randomUUID(), token = owner(), body = { reason: 'Batal' } } = {},
) {
  return request(ctx.app)
    .post(`/api/v1/expenses/${id}/reverse`)
    .set('Authorization', token)
    .set('Idempotency-Key', key)
    .send(body);
}

describe('business settings', () => {
  it('returns full settings to owner and a safe projection to other roles', async () => {
    const ownerResponse = await request(ctx.app)
      .get('/api/v1/settings')
      .set('Authorization', owner());
    expect(ownerResponse.status).toBe(200);
    expect(ownerResponse.body.data).toMatchObject({
      ktm_discount_per_unit: 2000,
      inventory_mode: 'DISABLED',
      costing_method: 'STANDARD',
      revision: 1,
    });

    const cashierResponse = await request(ctx.app)
      .get('/api/v1/settings')
      .set('Authorization', cashier());
    expect(cashierResponse.status).toBe(200);
    expect(cashierResponse.body.data.ktm_discount_per_unit).toBe(2000);
    expect(Object.hasOwn(cashierResponse.body.data, 'revision')).toBe(false);
    expect(Object.hasOwn(cashierResponse.body.data, 'costing_method')).toBe(false);

    await request(ctx.app)
      .get('/api/v1/settings')
      .set('Authorization', finance())
      .expect(200);
  });

  it('lets the owner patch settings with optimistic revision', async () => {
    const response = await request(ctx.app)
      .patch('/api/v1/settings')
      .set('Authorization', owner())
      .send({ ktm_discount_per_unit: 2500, brand_name: 'Tea Time Test' });
    expect(response.status).toBe(200);
    expect(response.body.data.ktm_discount_per_unit).toBe(2500);
    expect(response.body.data.revision).toBe(2);

    const stale = await request(ctx.app)
      .patch('/api/v1/settings')
      .set('Authorization', owner())
      .send({ expected_revision: 1, ktm_discount_per_unit: 3000 });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');

    const cashierView = await request(ctx.app)
      .get('/api/v1/settings')
      .set('Authorization', cashier());
    expect(cashierView.body.data.ktm_discount_per_unit).toBe(2500);

    const forbidden = await request(ctx.app)
      .patch('/api/v1/settings')
      .set('Authorization', cashier())
      .send({ ktm_discount_per_unit: 0 });
    expect(forbidden.status).toBe(403);
  });

  it('validates settings input', async () => {
    await request(ctx.app)
      .patch('/api/v1/settings')
      .set('Authorization', owner())
      .send({ timezone: 'Mars/Olympus' })
      .expect(400);

    await request(ctx.app)
      .patch('/api/v1/settings')
      .set('Authorization', owner())
      .send({ payment_methods: ['CASH', 'CASH'] })
      .expect(400);

    await request(ctx.app)
      .patch('/api/v1/settings')
      .set('Authorization', owner())
      .send({ unknown_setting: true })
      .expect(400);
  });
});

describe('expenses', () => {
  it('lists categories for owner/finance only', async () => {
    const response = await request(ctx.app)
      .get('/api/v1/expense-categories')
      .set('Authorization', finance());
    expect(response.status).toBe(200);
    expect(response.body.data.length).toBeGreaterThanOrEqual(4);

    await request(ctx.app)
      .get('/api/v1/expense-categories')
      .set('Authorization', cashier())
      .expect(403);
  });

  it('creates a draft without touching cash or reports', async () => {
    const response = await createExpense({ description: 'Draft gas' });
    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({
      description: 'Draft gas',
      amount: 50000,
      status: 'DRAFT',
      category_name: 'Operasional',
      category_accounting_type: 'OPERATING',
    });

    const movements = await ctx.db.query('SELECT count(*)::int AS count FROM cash_movements');
    expect(Number(movements.rows[0].count)).toBe(0);

    const forbidden = await createExpense({}, { token: cashier() });
    expect(forbidden.status).toBe(403);

    const financeCreate = await createExpense(
      { description: 'Finance draft' },
      { token: finance() },
    );
    expect(financeCreate.status).toBe(201);
  });

  it('lists, reads and updates drafts', async () => {
    const created = await createExpense({ description: 'Draft update' });
    const id = created.body.data.id;

    const list = await request(ctx.app)
      .get('/api/v1/expenses')
      .query({ status: 'DRAFT', from: todayJakarta(), to: todayJakarta() })
      .set('Authorization', owner());
    expect(list.status).toBe(200);
    expect(list.body.meta.total).toBeGreaterThanOrEqual(2);

    const patched = await request(ctx.app)
      .patch(`/api/v1/expenses/${id}`)
      .set('Authorization', owner())
      .send({ amount: 60000, notes: 'Naik' });
    expect(patched.status).toBe(200);
    expect(patched.body.data.amount).toBe(60000);

    const detail = await request(ctx.app)
      .get(`/api/v1/expenses/${id}`)
      .set('Authorization', owner());
    expect(detail.body.data.notes).toBe('Naik');

    const deleted = await request(ctx.app)
      .delete(`/api/v1/expenses/${id}`)
      .set('Authorization', owner());
    expect(deleted.status).toBe(200);
    expect(deleted.body.data.action).toBe('DELETED');
  });

  it('posts and reverses without cash when no account is selected', async () => {
    const created = await createExpense({ description: 'Post tanpa akun' });
    const id = created.body.data.id;
    const key = randomUUID();

    const posted = await postExpense(id, { key });
    expect(posted.status).toBe(200);
    expect(posted.body.data.status).toBe('POSTED');
    expect(posted.body.data.posted_at).toBeTruthy();

    const replay = await postExpense(id, { key });
    expect(replay.status).toBe(200);
    expect(replay.body.data.status).toBe('POSTED');

    const otherKey = await postExpense(id, { key: randomUUID() });
    expect(otherKey.status).toBe(200);

    const movements = await ctx.db.query('SELECT count(*)::int AS count FROM cash_movements');
    expect(Number(movements.rows[0].count)).toBe(0);

    const edit = await request(ctx.app)
      .patch(`/api/v1/expenses/${id}`)
      .set('Authorization', owner())
      .send({ amount: 70000 });
    expect(edit.status).toBe(409);
    expect(edit.body.error.code).toBe('INVALID_STATUS');

    await request(ctx.app)
      .delete(`/api/v1/expenses/${id}`)
      .set('Authorization', owner())
      .expect(409);

    const reversed = await reverseExpense(id, {
      body: { reason: 'Salah catat', date: todayJakarta() },
    });
    expect(reversed.status).toBe(200);
    expect(reversed.body.data.status).toBe('REVERSED');
    expect(reversed.body.data.reversal_reason).toBe('Salah catat');

    const reverseReplay = await reverseExpense(id, {
      key: randomUUID(),
      body: { reason: 'Ulang', date: todayJakarta() },
    });
    expect(reverseReplay.status).toBe(200);
    expect(reverseReplay.body.data.status).toBe('REVERSED');

    const refused = await postExpense(id);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('INVALID_STATUS');
  });

  it('records and reverses cash exactly once for a posted expense', async () => {
    await ctx.db.query(
      "UPDATE cash_accounts SET opening_confirmed = true WHERE id = $1",
      [DEMO_IDS.cashAccount],
    );

    try {
      const created = await createExpense({
        description: 'Post dengan kas',
        amount: 25000,
        account_id: DEMO_IDS.cashAccount,
      });
      const id = created.body.data.id;
      const postKey = randomUUID();

      const posted = await postExpense(id, { key: postKey });
      expect(posted.status).toBe(200);
      expect(posted.body.data.status).toBe('POSTED');

      let movements = await ctx.db.query(
        'SELECT amount_signed, source_type FROM cash_movements WHERE source_id = $1',
        [id],
      );
      expect(movements.rows).toHaveLength(1);
      expect(Number(movements.rows[0].amount_signed)).toBe(-25000);
      expect(movements.rows[0].source_type).toBe('EXPENSE');

      await postExpense(id, { key: postKey });
      movements = await ctx.db.query(
        'SELECT count(*)::int AS count FROM cash_movements WHERE source_id = $1',
        [id],
      );
      expect(Number(movements.rows[0].count)).toBe(1);

      const reversed = await reverseExpense(id);
      expect(reversed.status).toBe(200);
      expect(reversed.body.data.status).toBe('REVERSED');

      const all = await ctx.db.query(
        'SELECT amount_signed, source_type FROM cash_movements WHERE source_id = $1 ORDER BY amount_signed',
        [id],
      );
      expect(all.rows.map((row) => Number(row.amount_signed))).toEqual([-25000, 25000]);
    } finally {
      await ctx.db.query(
        "UPDATE cash_accounts SET opening_confirmed = false WHERE id = $1",
        [DEMO_IDS.cashAccount],
      );
    }
  });

  it('requires confirmed account, idempotency key and active category', async () => {
    const created = await createExpense({
      description: 'Akun belum dikonfirmasi',
      account_id: DEMO_IDS.cashAccount,
    });

    const noKey = await request(ctx.app)
      .post(`/api/v1/expenses/${created.body.data.id}/post`)
      .set('Authorization', owner())
      .send({});
    expect(noKey.status).toBe(400);

    const unconfirmed = await postExpense(created.body.data.id);
    expect(unconfirmed.status).toBe(422);
    expect(unconfirmed.body.error.code).toBe('INVALID_BUSINESS_RULE');

    await ctx.db.query('UPDATE expense_categories SET active = false WHERE id = $1', [
      operasionalCategoryId,
    ]);
    try {
      const inactive = await createExpense({ description: 'Kategori mati' });
      expect(inactive.status).toBe(422);
      expect(inactive.body.error.code).toBe('INVALID_BUSINESS_RULE');
    } finally {
      await ctx.db.query('UPDATE expense_categories SET active = true WHERE id = $1', [
        operasionalCategoryId,
      ]);
    }

    const invalidAmount = await createExpense({ amount: 0 });
    expect(invalidAmount.status).toBe(400);

    const invalidRange = await request(ctx.app)
      .get('/api/v1/expenses')
      .query({ from: '2026-12-09', to: '2026-12-01' })
      .set('Authorization', owner());
    expect(invalidRange.status).toBe(400);
    expect(invalidRange.body.error.code).toBe('INVALID_DATE');
  });
});
