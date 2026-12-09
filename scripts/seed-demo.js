import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { loadConfig } from '../src/config/env.js';
import { createLogger } from '../src/config/logger.js';
import { createDb } from '../src/config/db.js';
import { DEMO_IDS, seedDemo } from '../database/seeds/demo.js';

function uuidOrDefault(value, fallback, name) {
  if (!value) return fallback;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error(`${name} harus berupa UUID yang valid`);
  }
  return value;
}

async function runFromCli() {
  const config = loadConfig();
  const logger = createLogger(config);
  const db = createDb({ ...config, logger });

  try {
    const summary = await seedDemo(db, {
      ownerId: uuidOrDefault(process.env.SEED_OWNER_ID, DEMO_IDS.owner, 'SEED_OWNER_ID'),
      cashierId: uuidOrDefault(process.env.SEED_CASHIER_ID, DEMO_IDS.cashier, 'SEED_CASHIER_ID'),
      financeId: uuidOrDefault(process.env.SEED_FINANCE_ID, DEMO_IDS.finance, 'SEED_FINANCE_ID'),
      logger,
    });
    logger.info(summary, 'Demo seed finished');
  } catch (error) {
    if (error.code === '23503') {
      logger.error(
        'Profil demo tidak dapat dibuat karena FK auth.users. Buat user Supabase Auth terlebih dahulu lalu jalankan ulang dengan SEED_OWNER_ID, SEED_CASHIER_ID, dan SEED_FINANCE_ID.',
      );
    }
    throw error;
  } finally {
    await db.close();
  }
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  runFromCli().catch((error) => {
    console.error(`Seed demo gagal: ${error.message}`);
    process.exitCode = 1;
  });
}
