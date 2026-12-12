import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { loadConfig } from '../src/config/env.js';
import { createLogger } from '../src/config/logger.js';
import { createDb } from '../src/config/db.js';
import { seedBase } from '../database/seeds/base.js';

async function runFromCli() {
  const config = loadConfig();
  const logger = createLogger(config);
  const db = createDb({ ...config, logger });

  try {
    let ownerId = process.env.SEED_OWNER_ID;
    if (!ownerId) {
      const owner = await db.query(
        `SELECT id FROM profiles
         WHERE role = 'OWNER' AND active = true
         ORDER BY created_at, id LIMIT 1`,
      );
      ownerId = owner.rows[0]?.id;
    }
    if (!ownerId) {
      throw new Error(
        'Profil OWNER belum ada. Jalankan npm run seed:auth terlebih dahulu atau isi SEED_OWNER_ID.',
      );
    }

    const summary = await seedBase(db, { ownerId, logger });
    logger.info(summary, 'Base seed finished');
  } finally {
    await db.close();
  }
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  runFromCli().catch((error) => {
    console.error(`Seed base gagal: ${error.message}`);
    process.exitCode = 1;
  });
}
