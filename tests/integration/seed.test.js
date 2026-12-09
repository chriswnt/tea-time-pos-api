import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb } from '../support/pglite.js';
import { runMigrations } from '../../scripts/migrate.js';
import { DEMO_IDS, seedDemo } from '../../database/seeds/demo.js';

let db;

beforeAll(async () => {
  db = (await createTestDb()).db;
  await runMigrations(db);
}, 120000);

afterAll(async () => {
  await db.close();
});

describe('migration runner and demo seed', () => {
  it('tracks applied migrations exactly once', async () => {
    const firstRun = await runMigrations(db);
    expect(firstRun.applied).toEqual([]);
    const rows = await db.query('SELECT version FROM schema_migrations ORDER BY version');
    expect(rows.rows.map((row) => row.version)).toHaveLength(6);
  });

  it('seeds labeled demo data without enabling stock or cash', async () => {
    const summary = await seedDemo(db);
    expect(summary.products).toBe(3);

    const products = await db.query('SELECT name, price FROM products ORDER BY name');
    expect(products.rows.map((row) => row.name)).toEqual([
      'Original',
      'Susu Camomile',
      'Susu Valerian',
    ]);

    const costs = await db.query(
      'SELECT unit_cost FROM product_cost_history WHERE status = $1 ORDER BY unit_cost',
      ['ACTIVE'],
    );
    expect(costs.rows.map((row) => Number(row.unit_cost))).toEqual([7496, 8092, 10591]);

    const accounts = await db.query('SELECT opening_confirmed FROM cash_accounts');
    expect(accounts.rows).toHaveLength(3);
    expect(accounts.rows.every((row) => row.opening_confirmed === false)).toBe(true);

    const ingredients = await db.query('SELECT unit_cost FROM ingredients ORDER BY name');
    expect(ingredients.rows).toHaveLength(7);
  });

  it('is idempotent', async () => {
    await seedDemo(db, {
      ownerId: DEMO_IDS.owner,
      cashierId: DEMO_IDS.cashier,
      financeId: DEMO_IDS.finance,
    });
    const counts = await db.query(`
      SELECT
        (SELECT count(*)::int FROM products) AS products,
        (SELECT count(*)::int FROM product_cost_history WHERE status = 'ACTIVE') AS active_costs,
        (SELECT count(*)::int FROM cash_accounts) AS accounts
    `);
    expect(counts.rows[0]).toMatchObject({ products: 3, active_costs: 3, accounts: 3 });
  });
});
