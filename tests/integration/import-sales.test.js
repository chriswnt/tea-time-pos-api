import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import XLSX from 'xlsx';
import { createTestDb } from '../support/pglite.js';
import { runMigrations } from '../../scripts/migrate.js';
import { seedBase } from '../../database/seeds/base.js';
import {
  importSales,
  parseSalesWorkbook,
  validateSalesRows,
} from '../../database/imports/sales.js';

const OWNER_ID = '00000000-0000-4000-8000-000000000001';
const CASHIER_ID = '00000000-0000-4000-8000-000000000002';

const PRODUCTS = {
  Original: { sku: 'TT-ORI', unitPrice: 15000, unitCost: 7189 },
  'Susu Camomile': { sku: 'TT-CAM', unitPrice: 18000, unitCost: 8092 },
  'Susu Valerian': { sku: 'TT-VAL', unitPrice: 15000, unitCost: 7000 },
};

function makeItem(name, qty, ktm = false) {
  const product = PRODUCTS[name];
  const discount = ktm ? 2000 * qty : 0;
  return {
    productName: name,
    sku: product.sku,
    qty,
    unitPrice: product.unitPrice,
    unitCost: product.unitCost,
    discount,
    lineTotal: qty * product.unitPrice - discount,
  };
}

function makeRow({
  sourceRow = 5,
  legacyId = 'TRX-001',
  businessDate = '2026-11-19',
  paymentMethod = 'QRIS',
  ktm = false,
  items = [makeItem('Susu Camomile', 1)],
  rowHash = null,
  ...overrides
} = {}) {
  const totalQty = items.reduce((sum, item) => sum + item.qty, 0);
  const subtotal = items.reduce((sum, item) => sum + item.qty * item.unitPrice, 0);
  const discountTotal = items.reduce((sum, item) => sum + item.discount, 0);
  const hpp = items.reduce((sum, item) => sum + item.qty * item.unitCost, 0);
  const total = subtotal - discountTotal;
  const hash = rowHash ?? `hash-${legacyId}`;

  return {
    sourceRow,
    sourceSheet: 'Transaksi',
    legacyId,
    businessDate,
    time: '10:00:00',
    occurredAt: `${businessDate}T10:00:00+07:00`,
    paymentMethod,
    ktm,
    items,
    totalQty,
    subtotal,
    discountTotal,
    total,
    hpp,
    profit: total - hpp,
    amountReceived: paymentMethod === 'CASH' ? total : null,
    changeAmount: paymentMethod === 'CASH' ? 0 : null,
    raw: [],
    rowHash: hash,
    legacyRef: `${legacyId}|${businessDate}|${hash}`,
    ...overrides,
  };
}

const rows = [
  makeRow({
    sourceRow: 5,
    legacyId: 'TRX-001',
    paymentMethod: 'QRIS',
    items: [makeItem('Susu Camomile', 1)],
  }),
  makeRow({
    sourceRow: 6,
    legacyId: 'TRX-002',
    paymentMethod: 'CASH',
    items: [makeItem('Original', 1)],
  }),
];

const miniBaseline = {
  transactions: 2,
  bottles: 2,
  netSales: 33000,
  discount: 0,
  hpp: 15281,
  payments: { CASH: 15000, QRIS: 18000, TRANSFER: 0 },
  quantities: { Original: 1, 'Susu Camomile': 1, 'Susu Valerian': 0 },
  byDate: {
    '2026-11-19': { transactions: 2, bottles: 2, netSales: 33000, hpp: 15281 },
  },
};

let db;

beforeAll(async () => {
  db = (await createTestDb()).db;
  await runMigrations(db);
  await db.query(
    `INSERT INTO profiles (id, email, name, role)
     VALUES ($1, 'owner@test.local', 'Owner Test', 'OWNER'),
            ($2, 'cashier@test.local', 'Cashier Test', 'CASHIER')`,
    [OWNER_ID, CASHIER_ID],
  );
  await seedBase(db, { ownerId: OWNER_ID });
}, 120000);

afterAll(async () => {
  await db.close();
});

describe('sales workbook parser', () => {
  it('parses the cashier sheet and normalises nusa/QRIS rows', () => {
    const excelSerial = (isoDate) =>
      Math.round(Date.parse(`${isoDate}T00:00:00Z`) / 86400000 + 25569);

    const sheet = XLSX.utils.aoa_to_sheet([
      ['MESIN KASIR - DATA TRANSAKSI PENJUALAN'],
      [],
      [],
      [
        'ID Transaksi',
        'Tanggal',
        'Waktu',
        'Metode Pembayaran',
        'Qty Original',
        'Qty Susu Camomile',
        'Qty Susu Valerian',
        'Total Qty',
        'Diskon KTM',
        'Total Diskon',
        'Total Penjualan',
        'Total HPP',
        'Keuntungan Kotor',
      ],
      [
        'TRX-001',
        excelSerial('2026-11-19'),
        0.5,
        'Tunai',
        1,
        1,
        0,
        2,
        true,
        4000,
        29000,
        15281,
        13719,
      ],
    ]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Transaksi');
    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });

    const parsed = parseSalesWorkbook(buffer);

    expect(parsed.sheetName).toBe('Transaksi');
    expect(parsed.headerRow).toBe(4);
    expect(parsed.issues).toEqual([]);
    expect(parsed.rows).toHaveLength(1);

    const [row] = parsed.rows;
    expect(row.businessDate).toBe('2026-11-19');
    expect(row.time).toBe('12:00:00');
    expect(row.paymentMethod).toBe('CASH');
    expect(row.ktm).toBe(true);
    expect(row.items).toHaveLength(2);
    expect(row.subtotal).toBe(33000);
    expect(row.discountTotal).toBe(4000);
    expect(row.total).toBe(29000);
    expect(row.hpp).toBe(15281);
  });

  it('validates against a supplied baseline', () => {
    const result = validateSalesRows(rows, { baseline: miniBaseline });
    expect(result.issues).toEqual([]);
    expect(result.aggregate).toMatchObject({
      transactions: 2,
      bottles: 2,
      netSales: 33000,
      hpp: 15281,
    });
  });
});

describe('historical sales import', () => {
  it('inserts sales and items without cash or stock movements', async () => {
    const summary = await importSales(db, {
      rows,
      ownerId: OWNER_ID,
      cashierId: CASHIER_ID,
      sourceFile: 'test.xlsx',
      sourceHash: 'file-hash-1',
    });

    expect(summary).toMatchObject({
      skipped: false,
      transactions: 2,
      items: 2,
      bottles: 2,
      netSales: 33000,
      discount: 0,
      hpp: 15281,
      payments: { CASH: 15000, QRIS: 18000, TRANSFER: 0 },
    });

    const sales = await db.query(
      `SELECT invoice_no, legacy_ref, total, payment_method, amount_received, change_amount
       FROM sales ORDER BY invoice_no`,
    );
    expect(sales.rows.map((row) => row.invoice_no)).toEqual([
      'TT-20261119-0001',
      'TT-20261119-0002',
    ]);
    expect(sales.rows.map((row) => Number(row.total))).toEqual([18000, 15000]);

    const cashSale = sales.rows.find((row) => row.payment_method === 'CASH');
    expect(Number(cashSale.amount_received)).toBe(15000);
    expect(Number(cashSale.change_amount)).toBe(0);

    const items = await db.query(
      `SELECT product_name_snapshot, qty, unit_price, unit_cost, line_total
       FROM sale_items ORDER BY product_name_snapshot, qty`,
    );
    expect(items.rows).toHaveLength(2);
    expect(items.rows.map((row) => [row.product_name_snapshot, Number(row.unit_cost)])).toEqual([
      ['Original', 7189],
      ['Susu Camomile', 8092],
    ]);

    const ledger = await db.query(`
      SELECT
        (SELECT count(*)::int FROM cash_movements) AS cash,
        (SELECT count(*)::int FROM stock_movements) AS stock,
        (SELECT count(*)::int FROM import_batches WHERE status = 'IMPORTED') AS batches,
        (SELECT count(*)::int FROM import_rows) AS import_rows
    `);
    expect(ledger.rows[0]).toEqual({ cash: 0, stock: 0, batches: 1, import_rows: 2 });
  });

  it('skips a file that was already imported', async () => {
    const summary = await importSales(db, {
      rows,
      ownerId: OWNER_ID,
      cashierId: CASHIER_ID,
      sourceFile: 'test.xlsx',
      sourceHash: 'file-hash-1',
    });
    expect(summary.skipped).toBe(true);

    const count = await db.query('SELECT count(*)::int AS count FROM sales');
    expect(count.rows[0].count).toBe(2);
  });

  it('rejects duplicate legacy references from a different file', async () => {
    await expect(
      importSales(db, {
        rows,
        ownerId: OWNER_ID,
        cashierId: CASHIER_ID,
        sourceFile: 'test-copy.xlsx',
        sourceHash: 'file-hash-2',
      }),
    ).rejects.toThrow(/Legacy ref sudah ada/);

    const count = await db.query('SELECT count(*)::int AS count FROM sales');
    expect(count.rows[0].count).toBe(2);
  });

  it('aborts without writing when totals do not reconcile', async () => {
    const invalidRows = [
      makeRow({
        sourceRow: 7,
        legacyId: 'TRX-BAD',
        items: [makeItem('Original', 1)],
        total: 1,
      }),
    ];

    await expect(
      importSales(db, {
        rows: invalidRows,
        ownerId: OWNER_ID,
        cashierId: CASHIER_ID,
        sourceFile: 'invalid.xlsx',
        sourceHash: 'file-hash-3',
      }),
    ).rejects.toThrow(/Data penjualan tidak valid/);

    const counts = await db.query(`
      SELECT
        (SELECT count(*)::int FROM sales) AS sales,
        (SELECT count(*)::int FROM import_batches) AS batches
    `);
    expect(counts.rows[0]).toEqual({ sales: 2, batches: 1 });
  });
});
