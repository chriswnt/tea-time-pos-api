import { PGlite } from '@electric-sql/pglite';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const MIGRATIONS_DIR = path.join(process.cwd(), 'database', 'migrations');

function normalize(result) {
  const rows = result.rows ?? [];
  return {
    rows,
    rowCount: rows.length > 0 ? rows.length : (result.affectedRows ?? 0),
  };
}

export function createPgliteDb(pg) {
  return {
    pg,
    async query(text, params = []) {
      return normalize(await pg.query(text, params));
    },
    async withTransaction(fn) {
      return pg.transaction(async (tx) =>
        fn({
          query: async (text, params = []) => normalize(await tx.query(text, params)),
          exec: (sql) => tx.exec(sql),
        }),
      );
    },
    async healthCheck() {
      await pg.query('SELECT 1');
      return true;
    },
    async close() {
      await pg.close();
    },
  };
}

export async function createTestDb() {
  const pg = new PGlite();
  await pg.waitReady;
  return { pg, db: createPgliteDb(pg) };
}

export async function applyMigrations(pg, directory = MIGRATIONS_DIR) {
  const files = (await readdir(directory))
    .filter((file) => file.endsWith('.sql'))
    .sort();
  for (const file of files) {
    const sql = await readFile(path.join(directory, file), 'utf8');
    await pg.exec(sql);
  }
  return files;
}
