import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createTestContext, DEMO_USERS } from '../support/testApp.js';

let ctx;

beforeAll(async () => {
  ctx = await createTestContext();
}, 120000);

afterAll(async () => {
  await ctx.close();
});

describe('authentication and /me', () => {
  it('rejects a request without a bearer token', async () => {
    const response = await request(ctx.app).get('/api/v1/me');
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('rejects an invalid token', async () => {
    const response = await request(ctx.app)
      .get('/api/v1/me')
      .set('Authorization', 'Bearer not-a-real-token');
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('rejects an expired token with TOKEN_EXPIRED', async () => {
    const response = await request(ctx.app)
      .get('/api/v1/me')
      .set('Authorization', ctx.bearer(DEMO_USERS.owner, { __expired: true }));
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('TOKEN_EXPIRED');
  });

  it('returns the owner profile with wildcard permissions', async () => {
    const response = await request(ctx.app)
      .get('/api/v1/me')
      .set('Authorization', ctx.bearer(DEMO_USERS.owner));

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      id: DEMO_USERS.owner.id,
      name: 'Owner Demo',
      role: 'OWNER',
      active: true,
    });
    expect(response.body.data.permissions).toEqual(['*']);
  });

  it('returns cashier-safe permissions without cost/report access', async () => {
    const response = await request(ctx.app)
      .get('/api/v1/me')
      .set('Authorization', ctx.bearer(DEMO_USERS.cashier));

    expect(response.status).toBe(200);
    expect(response.body.data.permissions).toContain('sales:create');
    expect(response.body.data.permissions).not.toContain('reports:read');
    expect(response.body.data.permissions).not.toContain('expenses:write');
  });

  it('rejects a profile that does not exist', async () => {
    const response = await request(ctx.app)
      .get('/api/v1/me')
      .set('Authorization', ctx.bearer('00000000-0000-4000-8000-000000000999'));
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });

  it('rejects an inactive account', async () => {
    await ctx.db.query('UPDATE profiles SET active = false WHERE id = $1', [
      DEMO_USERS.cashier.id,
    ]);
    try {
      const response = await request(ctx.app)
        .get('/api/v1/me')
        .set('Authorization', ctx.bearer(DEMO_USERS.cashier));
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('ACCOUNT_INACTIVE');
    } finally {
      await ctx.db.query('UPDATE profiles SET active = true WHERE id = $1', [
        DEMO_USERS.cashier.id,
      ]);
    }
  });

  it('keeps health public', async () => {
    const response = await request(ctx.app).get('/api/v1/health');
    expect(response.status).toBe(200);
  });
});
