import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb } from '../support/pglite.js';
import { runMigrations } from '../../scripts/migrate.js';
import { seedBase } from '../../database/seeds/base.js';

const OWNER_ID = '00000000-0000-4000-8000-000000000001';
let db;

beforeAll(async () => {
  db = (await createTestDb()).db;
  await runMigrations(db);
  await db.query(
    `INSERT INTO profiles (id, email, name, role)
     VALUES ($1, 'owner@test.local', 'Owner Test', 'OWNER')`,
    [OWNER_ID],
  );
}, 120000);

afterAll(async () => {
  await db.close();
});

describe('base seed', () => {
  it('seeds real master data and legacy cost versions', async () => {
    const summary = await seedBase(db, { ownerId: OWNER_ID });
    expect(summary.products).toBe(3);

    const products = await db.query(
      'SELECT name, sku, price, inventory_enabled FROM products ORDER BY name',
    );
    expect(products.rows).toHaveLength(3);
    expect(products.rows.map((row) => row.name)).toEqual([
      'Original',
      'Susu Camomile',
      'Susu Valerian',
    ]);
    expect(products.rows.map((row) => Number(row.price))).toEqual([15000, 18000, 15000]);
    expect(products.rows.every((row) => row.inventory_enabled === false)).toBe(true);

    const costs = await db.query(
      `SELECT p.name, h.unit_cost
       FROM product_cost_history h
       JOIN products p ON p.id = h.product_id
       WHERE h.status = 'ACTIVE'
       ORDER BY p.name`,
    );
    expect(costs.rows.map((row) => Number(row.unit_cost))).toEqual([7189, 8092, 7000]);

    const ingredients = await db.query(
      'SELECT name, type, unit_cost FROM ingredients ORDER BY name',
    );
    expect(ingredients.rows).toHaveLength(7);
    const unitCost = (name) =>
      Number(ingredients.rows.find((row) => row.name === name).unit_cost);
    expect(unitCost('Madu')).toBeCloseTo(86.64, 6);
    expect(unitCost('Bunga Camomile Kering')).toBeCloseTo(11.933, 6);
    expect(unitCost('Akar Valerian')).toBeCloseTo(28.440333, 6);
    expect(unitCost('Air')).toBeCloseTo(1.633333, 6);
    expect(unitCost('Botol 250 ml')).toBeCloseTo(1105.666667, 6);
    expect(unitCost('Label Botol')).toBeCloseTo(1253.333333, 6);

    const accounts = await db.query(
      'SELECT name, type, opening_confirmed FROM cash_accounts ORDER BY name',
    );
    expect(accounts.rows).toHaveLength(3);
    expect(accounts.rows.every((row) => row.opening_confirmed === false)).toBe(true);
  });

  it('is idempotent', async () => {
    await seedBase(db, { ownerId: OWNER_ID });
    const counts = await db.query(`
      SELECT
        (SELECT count(*)::int FROM products) AS products,
        (SELECT count(*)::int FROM ingredients) AS ingredients,
        (SELECT count(*)::int FROM cash_accounts) AS cash_accounts,
        (SELECT count(*)::int FROM product_cost_history WHERE status = 'ACTIVE') AS active_costs
    `);
    expect(counts.rows[0]).toEqual({
      products: 3,
      ingredients: 7,
      cash_accounts: 3,
      active_costs: 3,
    });
  });
});
