import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyMigrations, createTestDb } from '../support/pglite.js';

let pg;
let db;
let migrationFiles;

beforeAll(async () => {
  const created = await createTestDb();
  pg = created.pg;
  db = created.db;
  migrationFiles = await applyMigrations(pg);
}, 120000);

afterAll(async () => {
  await db.close();
});

const OWNER_ID = '00000000-0000-4000-8000-000000000001';

describe('database migrations', () => {
  it('applies every migration in order', () => {
    expect(migrationFiles).toEqual([
      '001_core.sql',
      '002_sales.sql',
      '003_expenses.sql',
      '004_inventory.sql',
      '005_finance.sql',
      '006_guards.sql',
      '007_import_sales.sql',
    ]);
  });

  it('creates the expected business tables', async () => {
    const result = await db.query(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename",
    );
    const tables = result.rows.map((row) => row.tablename);
    for (const table of [
      'profiles',
      'business_settings',
      'products',
      'ingredients',
      'recipes',
      'recipe_items',
      'product_cost_history',
      'sales',
      'sale_items',
      'sale_voids',
      'idempotency_requests',
      'expense_categories',
      'expenses',
      'stock_movements',
      'stock_balances',
      'purchases',
      'production_batches',
      'cash_accounts',
      'cash_movements',
      'capital_contributions',
      'attachments',
      'audit_events',
    ]) {
      expect(tables).toContain(table);
    }
  });

  it('seeds singleton settings and expense categories', async () => {
    const settings = await db.query('SELECT * FROM business_settings WHERE id = 1');
    expect(settings.rowCount).toBe(1);
    expect(Number(settings.rows[0].ktm_discount_per_unit)).toBe(2000);

    const categories = await db.query('SELECT name FROM expense_categories ORDER BY name');
    expect(categories.rows.map((row) => row.name)).toEqual([
      'Lain-lain',
      'Operasional',
      'Pembelian Bahan',
      'Peralatan',
    ]);
  });

  it('enforces unique SKU', async () => {
    await db.query(
      'INSERT INTO profiles (id, email, name, role) VALUES ($1, $2, $3, $4)',
      [OWNER_ID, 'owner@example.test', 'Owner Test', 'OWNER'],
    );
    await db.query(
      'INSERT INTO products (sku, name, price) VALUES ($1, $2, $3)',
      ['SKU-1', 'Original', 15000],
    );
    await expect(
      db.query('INSERT INTO products (sku, name, price) VALUES ($1, $2, $3)', [
        'SKU-1',
        'Duplikat',
        10000,
      ]),
    ).rejects.toMatchObject({ code: '23505' });
  });

  it('allows only one active cost version per product', async () => {
    const product = await db.query('SELECT id FROM products WHERE sku = $1', ['SKU-1']);
    const productId = product.rows[0].id;

    await db.query(
      "INSERT INTO product_cost_history (product_id, unit_cost, status, source_type) VALUES ($1, $2, 'ACTIVE', 'LEGACY')",
      [productId, '7000'],
    );
    await expect(
      db.query(
        "INSERT INTO product_cost_history (product_id, unit_cost, status, source_type) VALUES ($1, $2, 'ACTIVE', 'LEGACY')",
        [productId, '7100'],
      ),
    ).rejects.toMatchObject({ code: '23505' });
  });

  it('keeps audit events append-only', async () => {
    const inserted = await db.query(
      "INSERT INTO audit_events (action, entity) VALUES ('TEST', 'test') RETURNING id",
    );
    await expect(
      db.query('UPDATE audit_events SET action = $1 WHERE id = $2', ['CHANGED', inserted.rows[0].id]),
    ).rejects.toMatchObject({ code: '23514' });
  });
});
