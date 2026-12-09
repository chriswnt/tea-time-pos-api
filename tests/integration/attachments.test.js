import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createTestContext, DEMO_USERS } from '../support/testApp.js';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const objects = new Map();

const fakeStorage = {
  configured: true,
  async upload(path, buffer, contentType) {
    objects.set(path, { buffer, contentType });
  },
  async createSignedUrl(path, expiresIn) {
    return `https://signed.test/${path}?expires=${expiresIn}`;
  },
  async remove(path) {
    objects.delete(path);
  },
};

let ctx;
let expenseId;

beforeAll(async () => {
  ctx = await createTestContext({ storage: fakeStorage });
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  const categories = await request(ctx.app)
    .get('/api/v1/expense-categories')
    .set('Authorization', ctx.bearer(DEMO_USERS.owner));
  const expense = await request(ctx.app)
    .post('/api/v1/expenses')
    .set('Authorization', ctx.bearer(DEMO_USERS.owner))
    .send({
      category_id: categories.body.data[0].id,
      description: 'Attachment test',
      amount: 10000,
      date: today,
    });
  expenseId = expense.body.data.id;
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

function upload({ token = owner(), ownerEntity = 'EXPENSE', ownerId = expenseId, buffer, contentType = 'image/png' }) {
  return request(ctx.app)
    .post('/api/v1/attachments')
    .set('Authorization', token)
    .field('owner_entity', ownerEntity)
    .field('owner_id', ownerId)
    .attach('file', buffer, { filename: 'proof.png', contentType });
}

describe('attachments', () => {
  it('uploads a validated private attachment and signs a short-lived URL', async () => {
    const buffer = Buffer.concat([PNG_SIGNATURE, Buffer.alloc(32, 1)]);
    const response = await upload({ buffer });

    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({
      owner_entity: 'EXPENSE',
      owner_id: expenseId,
      mime_type: 'image/png',
    });
    expect(response.body.data.size_bytes).toBe(buffer.length);
    expect(Object.hasOwn(response.body.data, 'storage_path')).toBe(false);

    const keys = [...objects.keys()];
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(
      new RegExp(`^attachments/expense/${expenseId}/[0-9a-f-]+\\.png$`),
    );

    const ownerUrl = await request(ctx.app)
      .get(`/api/v1/attachments/${response.body.data.id}/url`)
      .set('Authorization', owner());
    expect(ownerUrl.status).toBe(200);
    expect(ownerUrl.body.data.expires_in).toBe(300);
    expect(ownerUrl.body.data.url).toContain('https://signed.test/');

    await request(ctx.app)
      .get(`/api/v1/attachments/${response.body.data.id}/url`)
      .set('Authorization', finance())
      .expect(200);

    await request(ctx.app)
      .get(`/api/v1/attachments/${response.body.data.id}/url`)
      .set('Authorization', cashier())
      .expect(403);
  });

  it('rejects invalid MIME, mismatched signatures and cashier uploads', async () => {
    const text = await upload({
      buffer: Buffer.from('plain text'),
      contentType: 'text/plain',
    });
    expect(text.status).toBe(400);
    expect(text.body.error.code).toBe('INVALID_REQUEST');

    const mismatch = await upload({
      buffer: Buffer.from('plain text'),
      contentType: 'image/png',
    });
    expect(mismatch.status).toBe(400);
    expect(mismatch.body.error.code).toBe('INVALID_REQUEST');

    const forbidden = await upload({
      token: cashier(),
      buffer: Buffer.concat([PNG_SIGNATURE, Buffer.alloc(8)]),
    });
    expect(forbidden.status).toBe(403);
  });

  it('validates owner entities and finance scope', async () => {
    const missing = await upload({
      ownerId: '00000000-0000-4000-8000-000000000999',
      buffer: Buffer.concat([PNG_SIGNATURE, Buffer.alloc(8)]),
    });
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');

    const productionByFinance = await upload({
      token: finance(),
      ownerEntity: 'PRODUCTION',
      ownerId: '00000000-0000-4000-8000-000000000998',
      buffer: Buffer.concat([PNG_SIGNATURE, Buffer.alloc(8)]),
    });
    expect(productionByFinance.status).toBe(403);
  });

  it('blocks files above the configured limit', async () => {
    const oversized = Buffer.concat([PNG_SIGNATURE, Buffer.alloc(5 * 1024 * 1024, 1)]);
    const response = await upload({ buffer: oversized });
    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('returns 404 for an unknown attachment id', async () => {
    await request(ctx.app)
      .get('/api/v1/attachments/00000000-0000-4000-8000-000000000997/url')
      .set('Authorization', owner())
      .expect(404);
  });
});
