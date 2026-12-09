import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createLogger } from '../src/config/logger.js';
import { makeTestConfig } from './support/testConfig.js';

const config = makeTestConfig();
const logger = createLogger(config);
const verifier = {
  async verify() {
    throw new Error('verifier should not be called by public routes');
  },
};

function buildApp(dbOverrides = {}) {
  const db = {
    healthCheck: async () => true,
    query: async () => ({ rows: [], rowCount: 0 }),
    ...dbOverrides,
  };
  return createApp({ config, db, verifier, logger });
}

describe('GET /api/v1/health', () => {
  it('returns minimal readiness data and a request id', async () => {
    const response = await request(buildApp()).get('/api/v1/health');

    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('ok');
    expect(response.body.data.database).toBe('ok');
    expect(response.body.data.timezone).toBe('Asia/Jakarta');
    expect(response.headers['x-request-id']).toBeTruthy();
  });

  it('returns 503 without credentials when the database is unavailable', async () => {
    const response = await request(
      buildApp({
        healthCheck: async () => {
          throw new Error('connection refused');
        },
      }),
    ).get('/api/v1/health');

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(JSON.stringify(response.body)).not.toMatch(/connection refused/);
  });
});

describe('shared HTTP behaviour', () => {
  it('returns a JSON 404 for unknown routes', async () => {
    const response = await request(buildApp()).get('/api/v1/unknown');
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });

  it('maps malformed JSON to INVALID_JSON', async () => {
    const response = await request(buildApp())
      .post('/api/v1/products')
      .set('Content-Type', 'application/json')
      .send('{"broken":');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_JSON');
  });

  it('propagates a caller supplied request id', async () => {
    const response = await request(buildApp())
      .get('/api/v1/health')
      .set('X-Request-ID', 'test-request-123');
    expect(response.headers['x-request-id']).toBe('test-request-123');
  });
});
