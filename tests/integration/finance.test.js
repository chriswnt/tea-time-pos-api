import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createTestContext, DEMO_USERS } from '../support/testApp.js';
import { DEMO_IDS } from '../../database/seeds/demo.js';

let ctx;
let today;
let memberA;
let memberB;

beforeAll(async () => {
  ctx = await createTestContext();
  today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  const createdA = await request(ctx.app)
    .post('/api/v1/members')
    .set('Authorization', finance())
    .send({ name: 'Anggota A' });
  memberA = createdA.body.data.id;

  const createdB = await request(ctx.app)
    .post('/api/v1/members')
    .set('Authorization', owner())
    .send({ name: 'Anggota B' });
  memberB = createdB.body.data.id;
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

async function contribute(body, { key = randomUUID(), token = owner() } = {}) {
  return request(ctx.app)
    .post('/api/v1/capital')
    .set('Authorization', token)
    .set('Idempotency-Key', key)
    .send({
      member_id: memberA,
      amount: 50000,
      contribution_date: today,
      allocation_period: today.slice(0, 7),
      account_id: DEMO_IDS.cashAccount,
      ...body,
    });
}

describe('members and capital', () => {
  it('lists and creates members with role guards', async () => {
    const list = await request(ctx.app)
      .get('/api/v1/members')
      .set('Authorization', owner());
    expect(list.status).toBe(200);
    expect(list.body.meta.total).toBe(2);

    const byQuery = await request(ctx.app)
      .get('/api/v1/members')
      .query({ q: 'Anggota B' })
      .set('Authorization', finance());
    expect(byQuery.body.meta.total).toBe(1);
    expect(byQuery.body.data[0].name).toBe('Anggota B');

    await request(ctx.app)
      .get('/api/v1/members')
      .set('Authorization', cashier())
      .expect(403);

    const invalid = await request(ctx.app)
      .post('/api/v1/members')
      .set('Authorization', owner())
      .send({});
    expect(invalid.status).toBe(400);
  });

  it('requires a confirmed cash account and idempotency key for capital', async () => {
    const unconfirmed = await contribute({});
    expect(unconfirmed.status).toBe(422);
    expect(unconfirmed.body.error.code).toBe('INVALID_BUSINESS_RULE');

    const missingKey = await request(ctx.app)
      .post('/api/v1/capital')
      .set('Authorization', owner())
      .send({
        member_id: memberA,
        amount: 50000,
        contribution_date: today,
        allocation_period: today.slice(0, 7),
        account_id: DEMO_IDS.cashAccount,
      });
    expect(missingKey.status).toBe(400);

    await ctx.db.query(
      'UPDATE cash_accounts SET opening_confirmed = true WHERE id = $1',
      [DEMO_IDS.cashAccount],
    );
  });

  it('posts capital once, adds cash and never treats it as revenue', async () => {
    const key = randomUUID();
    const created = await contribute({}, { key });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({
      member_id: memberA,
      amount: 50000,
      status: 'POSTED',
      allocation_period: today.slice(0, 7),
    });

    const replay = await contribute({}, { key });
    expect(replay.status).toBe(200);
    expect(replay.body.data.id).toBe(created.body.data.id);

    const conflict = await contribute({ amount: 70000 }, { key });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');

    const movements = await ctx.db.query(
      "SELECT amount_signed, source_type FROM cash_movements WHERE source_id = $1",
      [created.body.data.id],
    );
    expect(movements.rows).toHaveLength(1);
    expect(Number(movements.rows[0].amount_signed)).toBe(50000);
    expect(movements.rows[0].source_type).toBe('CAPITAL_CONTRIBUTION');

    const list = await request(ctx.app)
      .get('/api/v1/capital')
      .query({ member_id: memberA, allocation_period: today.slice(0, 7) })
      .set('Authorization', finance());
    expect(list.status).toBe(200);
    expect(list.body.meta.total).toBe(1);
    expect(list.body.data[0].member_name).toBe('Anggota A');

    await request(ctx.app)
      .get('/api/v1/capital')
      .set('Authorization', cashier())
      .expect(403);
  });

  it('rejects inactive members and invalid periods', async () => {
    await ctx.db.query('UPDATE members SET active = false WHERE id = $1', [memberB]);
    const inactive = await contribute({ member_id: memberB });
    expect(inactive.status).toBe(422);
    expect(inactive.body.error.code).toBe('INVALID_BUSINESS_RULE');

    const invalidPeriod = await contribute({ allocation_period: '2026-13' });
    expect(invalidPeriod.status).toBe(400);
  });

  it('exposes cash accounts and ledger with filters', async () => {
    const accounts = await request(ctx.app)
      .get('/api/v1/cash/accounts')
      .set('Authorization', owner());
    expect(accounts.status).toBe(200);
    const cash = accounts.body.data.find((account) => account.id === DEMO_IDS.cashAccount);
    expect(cash).toMatchObject({
      type: 'CASH',
      opening_confirmed: true,
      configuration_status: 'CONFIGURED',
    });
    const qris = accounts.body.data.find((account) => account.type === 'QRIS_PENDING');
    expect(qris.configuration_status).toBe('UNCONFIGURED');

    const movements = await request(ctx.app)
      .get('/api/v1/cash/movements')
      .query({
        account_id: DEMO_IDS.cashAccount,
        source_type: 'CAPITAL_CONTRIBUTION',
        from: today,
        to: today,
      })
      .set('Authorization', finance());
    expect(movements.status).toBe(200);
    expect(movements.body.meta.total).toBe(1);
    expect(movements.body.data[0]).toMatchObject({
      account_id: DEMO_IDS.cashAccount,
      amount_signed: 50000,
      source_type: 'CAPITAL_CONTRIBUTION',
      business_date: today,
    });

    await request(ctx.app)
      .get('/api/v1/cash/movements')
      .set('Authorization', cashier())
      .expect(403);

    const invalidRange = await request(ctx.app)
      .get('/api/v1/cash/movements')
      .query({ from: '2026-12-09', to: '2026-12-01' })
      .set('Authorization', owner());
    expect(invalidRange.status).toBe(400);
    expect(invalidRange.body.error.code).toBe('INVALID_DATE');
  });
});
