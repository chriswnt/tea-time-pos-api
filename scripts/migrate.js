import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig } from '../src/config/env.js';
import { createLogger } from '../src/config/logger.js';
import { createDb } from '../src/config/db.js';

const MIGRATIONS_DIR = path.join(process.cwd(), 'database', 'migrations');
const MIGRATION_LOCK_KEY = 'tea_time_pos_api_migrations';

export async function runMigrations(db, { directory = MIGRATIONS_DIR, logger } = {}) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  const files = (await readdir(directory))
    .filter((file) => file.endsWith('.sql'))
    .sort();
  const applied = new Set(
    (await db.query('SELECT version FROM schema_migrations')).rows.map((row) => row.version),
  );

  const executed = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = await readFile(path.join(directory, file), 'utf8');
    await db.withTransaction(async (tx) => {
      if (typeof tx.exec === 'function') {
        await tx.exec(sql);
      } else {
        await tx.query(sql);
      }
      await tx.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
    });
    executed.push(file);
    logger?.info({ migration: file }, 'Migration applied');
  }

  return { applied: executed, skipped: files.filter((file) => applied.has(file)) };
}

async function runFromCli() {
  const config = loadConfig();
  if (!config.databaseUrl) {
    throw new Error('DATABASE_URL wajib diisi untuk menjalankan migration');
  }
  const logger = createLogger(config);
  const db = createDb({ ...config, logger });
  const lockClient = await db.pool.connect();

  try {
    await lockClient.query('SELECT pg_advisory_lock(hashtext($1))', [MIGRATION_LOCK_KEY]);
    const result = await runMigrations(db, { logger });
    logger.info(
      { applied: result.applied.length, skipped: result.skipped.length },
      'Migration run finished',
    );
  } finally {
    try {
      await lockClient.query('SELECT pg_advisory_unlock(hashtext($1))', [MIGRATION_LOCK_KEY]);
    } finally {
      lockClient.release();
      await db.close();
    }
  }
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  runFromCli().catch((error) => {
    console.error(`Migration gagal: ${error.message}`);
    process.exitCode = 1;
  });
}
