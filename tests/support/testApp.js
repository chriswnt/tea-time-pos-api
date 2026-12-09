import { createApp } from '../../src/app.js';
import { createLogger } from '../../src/config/logger.js';
import { AppError } from '../../src/errors/AppError.js';
import { runMigrations } from '../../scripts/migrate.js';
import { DEMO_IDS, seedDemo } from '../../database/seeds/demo.js';
import { createTestDb } from './pglite.js';
import { makeTestConfig } from './testConfig.js';

export const DEMO_USERS = Object.freeze({
  owner: { id: DEMO_IDS.owner, email: 'owner.demo@teatime.local', role: 'OWNER' },
  cashier: { id: DEMO_IDS.cashier, email: 'kasir.demo@teatime.local', role: 'CASHIER' },
  finance: { id: DEMO_IDS.finance, email: 'finance.demo@teatime.local', role: 'FINANCE' },
});

export async function createTestContext({ seed = true, storage = null } = {}) {
  const { pg, db } = await createTestDb();
  await runMigrations(db);
  if (seed) {
    await seedDemo(db);
  }

  const config = makeTestConfig();
  const logger = createLogger(config);
  const tokens = new Map();

  const verifier = {
    async verify(token) {
      const payload = tokens.get(token);
      if (!payload) {
        throw new AppError(401, 'UNAUTHENTICATED', 'Token autentikasi tidak valid');
      }
      if (payload.__expired) {
        throw new AppError(401, 'TOKEN_EXPIRED', 'Sesi telah berakhir');
      }
      return payload;
    },
  };

  const app = createApp({ config, db, verifier, logger, storage });

  function issueToken(user, overrides = {}) {
    const profile = typeof user === 'string' ? { id: user, email: `${user}@test.local` } : user;
    const token = `test.${profile.id}.${tokens.size}.${Math.random().toString(36).slice(2)}`;
    tokens.set(token, { sub: profile.id, email: profile.email, ...overrides });
    return token;
  }

  function bearer(user, overrides = {}) {
    return `Bearer ${issueToken(user, overrides)}`;
  }

  return {
    pg,
    db,
    app,
    config,
    tokens,
    issueToken,
    bearer,
    close: () => db.close(),
  };
}
