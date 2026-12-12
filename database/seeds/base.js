import Decimal from 'decimal.js';

export const BASE_IDS = Object.freeze({
  original: '10000000-0000-4000-8000-000000000101',
  camomile: '10000000-0000-4000-8000-000000000102',
  valerian: '10000000-0000-4000-8000-000000000103',
  honey: '10000000-0000-4000-8000-000000000301',
  milk: '10000000-0000-4000-8000-000000000302',
  camomileFlower: '10000000-0000-4000-8000-000000000303',
  valerianRoot: '10000000-0000-4000-8000-000000000304',
  water: '10000000-0000-4000-8000-000000000305',
  bottle: '10000000-0000-4000-8000-000000000306',
  label: '10000000-0000-4000-8000-000000000307',
  cashAccount: '10000000-0000-4000-8000-000000000501',
  qrisAccount: '10000000-0000-4000-8000-000000000502',
  bankAccount: '10000000-0000-4000-8000-000000000503',
});

export const BASE_PRODUCTS = Object.freeze([
  {
    id: BASE_IDS.original,
    sku: 'TT-ORI',
    name: 'Original',
    sizeMl: 250,
    price: 15000,
    hpp: '7189',
  },
  {
    id: BASE_IDS.camomile,
    sku: 'TT-CAM',
    name: 'Susu Camomile',
    sizeMl: 250,
    price: 18000,
    hpp: '8092',
  },
  {
    id: BASE_IDS.valerian,
    sku: 'TT-VAL',
    name: 'Susu Valerian',
    sizeMl: 250,
    price: 15000,
    hpp: '7000',
  },
]);

export const BASE_INGREDIENTS = Object.freeze([
  {
    id: BASE_IDS.honey,
    name: 'Madu',
    type: 'RAW',
    baseUnit: 'ml',
    purchasePrice: 43320,
    packageQty: '500',
    packageUnit: 'ml',
  },
  {
    id: BASE_IDS.milk,
    name: 'Susu',
    type: 'RAW',
    baseUnit: 'g',
    purchasePrice: 16000,
    packageQty: '500',
    packageUnit: 'g',
  },
  {
    id: BASE_IDS.camomileFlower,
    name: 'Bunga Camomile Kering',
    type: 'RAW',
    baseUnit: 'g',
    purchasePrice: 59665,
    packageQty: '5000',
    packageUnit: 'g',
  },
  {
    id: BASE_IDS.valerianRoot,
    name: 'Akar Valerian',
    type: 'RAW',
    baseUnit: 'g',
    purchasePrice: 85321,
    packageQty: '3000',
    packageUnit: 'g',
  },
  {
    id: BASE_IDS.water,
    name: 'Air',
    type: 'RAW',
    baseUnit: 'ml',
    purchasePrice: 24500,
    packageQty: '15000',
    packageUnit: 'ml',
  },
  {
    id: BASE_IDS.bottle,
    name: 'Botol 250 ml',
    type: 'PACKAGING',
    baseUnit: 'pcs',
    purchasePrice: 165850,
    packageQty: '150',
    packageUnit: 'pcs',
  },
  {
    id: BASE_IDS.label,
    name: 'Label Botol',
    type: 'PACKAGING',
    baseUnit: 'pcs',
    purchasePrice: 188000,
    packageQty: '150',
    packageUnit: 'pcs',
  },
]);

export const BASE_CASH_ACCOUNTS = Object.freeze([
  { id: BASE_IDS.cashAccount, name: 'Kas Tunai', type: 'CASH' },
  { id: BASE_IDS.qrisAccount, name: 'QRIS Pending', type: 'QRIS_PENDING' },
  { id: BASE_IDS.bankAccount, name: 'Bank', type: 'BANK' },
]);

const COST_REASON =
  'HPP master kasir historis (import 19 Nov-5 Des 2026); perlu approval owner untuk live costing';

export async function seedBase(db, { ownerId, logger } = {}) {
  if (!ownerId) {
    throw new Error('ownerId wajib diisi; jalankan seed:auth terlebih dahulu');
  }

  return db.withTransaction(async (tx) => {
    for (const product of BASE_PRODUCTS) {
      const inserted = await tx.query(
        `INSERT INTO products
           (id, sku, name, size_ml, price, active, inventory_enabled, created_by)
         VALUES ($1, $2, $3, $4, $5, true, false, $6)
         ON CONFLICT (id) DO NOTHING
         RETURNING id`,
        [product.id, product.sku, product.name, product.sizeMl, product.price, ownerId],
      );

      let productId = inserted.rows[0]?.id;
      if (!productId) {
        const existing = await tx.query(
          'SELECT id FROM products WHERE sku = $1 OR id = $2 ORDER BY id LIMIT 1',
          [product.sku, product.id],
        );
        productId = existing.rows[0]?.id;
      }
      if (!productId) {
        throw new Error(`Produk ${product.name} tidak dapat dibuat atau ditemukan`);
      }

      await tx.query(
        `INSERT INTO product_cost_history
           (product_id, unit_cost, approved_by, status, reason, source_type)
         SELECT $1, $2, $3, 'ACTIVE', $4, 'LEGACY'
         WHERE NOT EXISTS (
           SELECT 1 FROM product_cost_history WHERE product_id = $1 AND status = 'ACTIVE'
         )`,
        [productId, product.hpp, ownerId, COST_REASON],
      );
    }

    for (const ingredient of BASE_INGREDIENTS) {
      const existing = await tx.query('SELECT id FROM ingredients WHERE name = $1 LIMIT 1', [
        ingredient.name,
      ]);
      if (existing.rows.length > 0) continue;

      const unitCost = new Decimal(ingredient.purchasePrice)
        .div(new Decimal(ingredient.packageQty))
        .toFixed(6);

      await tx.query(
        `INSERT INTO ingredients
           (id, name, type, base_unit, purchase_price, package_qty, package_unit, unit_cost, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT DO NOTHING`,
        [
          ingredient.id,
          ingredient.name,
          ingredient.type,
          ingredient.baseUnit,
          ingredient.purchasePrice,
          ingredient.packageQty,
          ingredient.packageUnit,
          unitCost,
          ownerId,
        ],
      );
    }

    for (const account of BASE_CASH_ACCOUNTS) {
      await tx.query(
        `INSERT INTO cash_accounts (id, name, type, active, opening_confirmed)
         VALUES ($1, $2, $3, true, false)
         ON CONFLICT DO NOTHING`,
        [account.id, account.name, account.type],
      );
    }

    const summary = {
      products: BASE_PRODUCTS.length,
      ingredients: BASE_INGREDIENTS.length,
      cashAccounts: BASE_CASH_ACCOUNTS.length,
      costs: BASE_PRODUCTS.map((product) => ({
        product: product.name,
        unit_cost: product.hpp,
      })),
      note: 'Opening stock and cash remain unconfirmed until owner approval.',
    };

    logger?.info(summary, 'Base seed applied');
    return summary;
  });
}
