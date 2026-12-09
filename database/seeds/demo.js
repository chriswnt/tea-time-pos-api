import Decimal from 'decimal.js';

export const DEMO_IDS = Object.freeze({
  owner: '00000000-0000-4000-8000-000000000001',
  cashier: '00000000-0000-4000-8000-000000000002',
  finance: '00000000-0000-4000-8000-000000000003',
  original: '00000000-0000-4000-8000-000000000101',
  camomile: '00000000-0000-4000-8000-000000000102',
  valerian: '00000000-0000-4000-8000-000000000103',
  costOriginal: '00000000-0000-4000-8000-000000000401',
  costCamomile: '00000000-0000-4000-8000-000000000402',
  costValerian: '00000000-0000-4000-8000-000000000403',
  cashAccount: '00000000-0000-4000-8000-000000000501',
  qrisAccount: '00000000-0000-4000-8000-000000000502',
  bankAccount: '00000000-0000-4000-8000-000000000503',
});

const DEMO_PRODUCTS = [
  {
    id: DEMO_IDS.original,
    sku: 'DEMO-ORI',
    name: 'Original',
    price: 15000,
    costId: DEMO_IDS.costOriginal,
    cost: '7496',
  },
  {
    id: DEMO_IDS.camomile,
    sku: 'DEMO-CAM',
    name: 'Susu Camomile',
    price: 18000,
    costId: DEMO_IDS.costCamomile,
    cost: '8092',
  },
  {
    id: DEMO_IDS.valerian,
    sku: 'DEMO-VAL',
    name: 'Susu Valerian',
    price: 15000,
    costId: DEMO_IDS.costValerian,
    cost: '10591',
  },
];

const DEMO_INGREDIENTS = [
  {
    id: '00000000-0000-4000-8000-000000000301',
    name: 'Madu',
    type: 'RAW',
    baseUnit: 'ml',
    price: 43320,
    packageQty: '500',
    packageUnit: 'ml',
  },
  {
    id: '00000000-0000-4000-8000-000000000302',
    name: 'Susu',
    type: 'RAW',
    baseUnit: 'g',
    price: 16000,
    packageQty: '500',
    packageUnit: 'g',
  },
  {
    id: '00000000-0000-4000-8000-000000000303',
    name: 'Bunga Camomile Kering',
    type: 'RAW',
    baseUnit: 'g',
    price: 120000,
    packageQty: '1000',
    packageUnit: 'g',
  },
  {
    id: '00000000-0000-4000-8000-000000000304',
    name: 'Akar Valerian',
    type: 'RAW',
    baseUnit: 'g',
    price: 150000,
    packageQty: '500',
    packageUnit: 'g',
  },
  {
    id: '00000000-0000-4000-8000-000000000305',
    name: 'Air',
    type: 'RAW',
    baseUnit: 'ml',
    price: 5000,
    packageQty: '1000',
    packageUnit: 'ml',
  },
  {
    id: '00000000-0000-4000-8000-000000000306',
    name: 'Botol 250 ml',
    type: 'PACKAGING',
    baseUnit: 'pcs',
    price: 3000,
    packageQty: '1',
    packageUnit: 'pcs',
  },
  {
    id: '00000000-0000-4000-8000-000000000307',
    name: 'Label Botol',
    type: 'PACKAGING',
    baseUnit: 'pcs',
    price: 500,
    packageQty: '1',
    packageUnit: 'pcs',
  },
];

const DEMO_CASH_ACCOUNTS = [
  { id: DEMO_IDS.cashAccount, name: 'Kas Tunai', type: 'CASH' },
  { id: DEMO_IDS.qrisAccount, name: 'QRIS Pending', type: 'QRIS_PENDING' },
  { id: DEMO_IDS.bankAccount, name: 'Bank', type: 'BANK' },
];

export async function seedDemo(
  db,
  {
    ownerId = DEMO_IDS.owner,
    cashierId = DEMO_IDS.cashier,
    financeId = DEMO_IDS.finance,
    logger,
  } = {},
) {
  return db.withTransaction(async (tx) => {
    const profiles = [
      [ownerId, 'owner.demo@teatime.local', 'Owner Demo', 'OWNER'],
      [cashierId, 'kasir.demo@teatime.local', 'Kasir Demo', 'CASHIER'],
      [financeId, 'finance.demo@teatime.local', 'Finance Demo', 'FINANCE'],
    ];
    for (const [id, email, name, role] of profiles) {
      await tx.query(
        `INSERT INTO profiles (id, email, name, role)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO NOTHING`,
        [id, email, name, role],
      );
    }

    for (const product of DEMO_PRODUCTS) {
      await tx.query(
        `INSERT INTO products (id, sku, name, size_ml, price, description, active, inventory_enabled, created_by)
         VALUES ($1, $2, $3, 250, $4, $5, true, false, $6)
         ON CONFLICT (id) DO NOTHING`,
        [
          product.id,
          product.sku,
          product.name,
          product.price,
          'Seed demo — bukan data produksi',
          ownerId,
        ],
      );

      await tx.query(
        `INSERT INTO product_cost_history
           (id, product_id, unit_cost, approved_by, status, reason, source_type)
         SELECT $1, $2, $3, $4, 'ACTIVE', $5, 'LEGACY'
         WHERE NOT EXISTS (
           SELECT 1 FROM product_cost_history WHERE product_id = $2 AND status = 'ACTIVE'
         )
         ON CONFLICT (id) DO NOTHING`,
        [
          product.costId,
          product.id,
          product.cost,
          ownerId,
          'DEMO: HPP master historis, bukan biaya live yang disetujui owner',
        ],
      );
    }

    for (const ingredient of DEMO_INGREDIENTS) {
      const unitCost = new Decimal(ingredient.price)
        .div(new Decimal(ingredient.packageQty))
        .toFixed(6);
      await tx.query(
        `INSERT INTO ingredients
           (id, name, type, base_unit, purchase_price, package_qty, package_unit, unit_cost, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (id) DO NOTHING`,
        [
          ingredient.id,
          ingredient.name,
          ingredient.type,
          ingredient.baseUnit,
          ingredient.price,
          ingredient.packageQty,
          ingredient.packageUnit,
          unitCost,
          ownerId,
        ],
      );
    }

    for (const account of DEMO_CASH_ACCOUNTS) {
      await tx.query(
        `INSERT INTO cash_accounts (id, name, type, active, opening_confirmed)
         VALUES ($1, $2, $3, true, false)
         ON CONFLICT (id) DO NOTHING`,
        [account.id, account.name, account.type],
      );
    }

    logger?.info({ products: DEMO_PRODUCTS.length, ingredients: DEMO_INGREDIENTS.length }, 'Demo seed applied');

    return {
      profiles: profiles.length,
      products: DEMO_PRODUCTS.length,
      ingredients: DEMO_INGREDIENTS.length,
      cashAccounts: DEMO_CASH_ACCOUNTS.length,
      note: 'Stock and cash opening remain UNCONFIGURED until owner-approved opening balances exist.',
    };
  });
}
