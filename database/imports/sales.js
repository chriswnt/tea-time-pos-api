import { createHash, randomUUID } from 'node:crypto';
import XLSX from 'xlsx';
import { isValidDateString } from '../../src/utils/date.js';
import { insertSaleItem, nextInvoiceSequence } from '../../src/repositories/sales.js';
import { writeAudit } from '../../src/utils/audit.js';

export const KTM_DISCOUNT_PER_BOTTLE = 2000;

export const PRODUCT_DEFINITIONS = Object.freeze([
  { name: 'Original', sku: 'TT-ORI', price: 15000, hpp: 7189 },
  { name: 'Susu Camomile', sku: 'TT-CAM', price: 18000, hpp: 8092 },
  { name: 'Susu Valerian', sku: 'TT-VAL', price: 15000, hpp: 7000 },
]);

export const SALES_BASELINE = Object.freeze({
  transactions: 46,
  bottles: 69,
  netSales: 1196000,
  discount: 10000,
  hpp: 547512,
  payments: { CASH: 300000, QRIS: 896000, TRANSFER: 0 },
  quantities: { Original: 12, 'Susu Camomile': 57, 'Susu Valerian': 0 },
  byDate: {
    '2026-11-19': { transactions: 11, bottles: 19, netSales: 323000, hpp: 149233 },
    '2026-11-20': { transactions: 5, bottles: 9, netSales: 157000, hpp: 71925 },
    '2026-11-21': { transactions: 5, bottles: 6, netSales: 103000, hpp: 47649 },
    '2026-11-22': { transactions: 7, bottles: 9, netSales: 162000, hpp: 72828 },
    '2026-11-23': { transactions: 4, bottles: 4, netSales: 64000, hpp: 30562 },
    '2026-12-05': { transactions: 14, bottles: 22, netSales: 387000, hpp: 175315 },
  },
});

const HEADER_ALIASES = Object.freeze({
  id: ['ID Transaksi', 'ID', 'Invoice'],
  date: ['Tanggal'],
  time: ['Waktu'],
  paymentMethod: ['Metode Pembayaran'],
  qtyOriginal: ['Qty Original'],
  qtyCamomile: ['Qty Susu Camomile', 'Qty Camomile'],
  qtyValerian: ['Qty Susu Valerian', 'Qty Valerian'],
  totalQty: ['Total Qty'],
  ktm: ['Diskon KTM', 'KTM'],
  discount: ['Total Diskon', 'Diskon'],
  total: ['Total Penjualan', 'Total'],
  hpp: ['Total HPP', 'HPP'],
  profit: ['Keuntungan Kotor', 'Laba Kotor'],
});

function pad(value, length = 2) {
  return String(value).padStart(length, '0');
}

function normalizeHeader(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function toNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;

  let text = String(value).trim();
  if (!text) return null;
  text = text.replace(/[^\d,.-]/g, '');
  if (/^-?\d{1,3}(\.\d{3})+$/.test(text)) text = text.replaceAll('.', '');
  if (text.includes(',') && !text.includes('.')) text = text.replace(',', '.');
  else text = text.replaceAll(',', '');

  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function toInteger(value) {
  const parsed = toNumber(value);
  return parsed !== null && Number.isInteger(parsed) ? parsed : null;
}

function parseBoolean(value) {
  if (value === true || value === 1) return true;
  if (value === false || value === 0 || value === null || value === undefined || value === '') return false;
  const text = String(value).trim().toLowerCase();
  return ['true', 'ya', 'yes', '1', 'ktm'].includes(text);
}

function parseBusinessDate(value) {
  if (value === null || value === undefined || value === '') return null;

  if (typeof value === 'number') {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (!parsed) return null;
    return `${parsed.y}-${pad(parsed.m)}-${pad(parsed.d)}`;
  }

  if (value instanceof Date) {
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    const iso = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

    const local = trimmed.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    if (local) return `${local[3]}-${pad(local[2])}-${pad(local[1])}`;
  }

  return null;
}

function parseTime(value) {
  if (value === null || value === undefined || value === '') return '12:00:00';

  if (typeof value === 'number') {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (!parsed) return null;
    return `${pad(parsed.H)}:${pad(parsed.M)}:${pad(parsed.S)}`;
  }

  if (value instanceof Date) {
    return `${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    const withDate = trimmed.match(/(?:T|\s)(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (withDate) {
      return `${pad(withDate[1])}:${withDate[2]}:${withDate[3] ?? '00'}`;
    }
    const timeOnly = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (timeOnly) {
      return `${pad(timeOnly[1])}:${timeOnly[2]}:${timeOnly[3] ?? '00'}`;
    }
  }

  return null;
}

function normalizePaymentMethod(value) {
  const text = String(value ?? '').trim().toUpperCase();
  if (text === 'TUNAI' || text === 'CASH') return 'CASH';
  if (text === 'QRIS') return 'QRIS';
  if (text === 'TRANSFER' || text === 'BANK') return 'TRANSFER';
  return null;
}

function findHeaderRow(rows) {
  for (let index = 0; index < Math.min(rows.length, 30); index += 1) {
    const normalized = rows[index].map(normalizeHeader);
    const columns = {};

    for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
      const targets = aliases.map(normalizeHeader);
      const column = normalized.findIndex((header) => targets.includes(header));
      if (column >= 0) columns[key] = column;
    }

    if (['id', 'date', 'paymentMethod', 'total'].every((key) => columns[key] !== undefined)) {
      return { index, columns };
    }
  }

  return null;
}

function findSalesSheet(workbook) {
  const candidates = [...workbook.SheetNames].sort((left, right) => {
    const score = (name) => {
      const value = name.toLowerCase();
      if (value.includes('transaksi')) return 2;
      if (value.includes('kasir')) return 1;
      return 0;
    };
    return score(right) - score(left);
  });

  for (const name of candidates) {
    const sheet = workbook.Sheets[name];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: null });
    const header = findHeaderRow(rows);
    if (header) return { name, rows, header };
  }

  throw new Error(
    'Sheet transaksi tidak ditemukan. Dicari header: ID Transaksi, Tanggal, Metode Pembayaran, Total Penjualan.',
  );
}

function sanitizeRawRow(row) {
  return row.map((value) => (value instanceof Date ? value.toISOString() : value));
}

function hashRow(row) {
  return createHash('sha256')
    .update(
      JSON.stringify({
        legacyId: row.legacyId,
        businessDate: row.businessDate,
        time: row.time,
        paymentMethod: row.paymentMethod,
        ktm: row.ktm,
        items: row.items,
        subtotal: row.subtotal,
        discountTotal: row.discountTotal,
        total: row.total,
        hpp: row.hpp,
      }),
    )
    .digest('hex');
}

function buildSaleRow(raw, columns, sourceRow, sourceSheet, issues) {
  const legacyId = String(raw[columns.id] ?? '').trim();
  if (!legacyId) return null;

  const businessDate = parseBusinessDate(raw[columns.date]);
  if (!businessDate || !isValidDateString(businessDate)) {
    issues.push(`Baris ${sourceRow}: tanggal tidak valid (${raw[columns.date]})`);
    return null;
  }

  let time = parseTime(raw[columns.time]);
  if (!time) {
    issues.push(`Baris ${sourceRow}: waktu tidak valid (${raw[columns.time]})`);
    time = '12:00:00';
  }

  const paymentMethod = normalizePaymentMethod(raw[columns.paymentMethod]);
  if (!paymentMethod) {
    issues.push(`Baris ${sourceRow}: metode pembayaran tidak dikenal (${raw[columns.paymentMethod]})`);
  }

  const ktm = parseBoolean(raw[columns.ktm]);
  const quantities = {};
  for (const product of PRODUCT_DEFINITIONS) {
    const key =
      product.name === 'Original'
        ? 'qtyOriginal'
        : product.name === 'Susu Camomile'
          ? 'qtyCamomile'
          : 'qtyValerian';
    const qty = toInteger(raw[columns[key]] ?? 0);
    if (qty === null || qty < 0) {
      issues.push(`Baris ${sourceRow}: qty ${product.name} tidak valid (${raw[columns[key]]})`);
      quantities[product.name] = 0;
    } else {
      quantities[product.name] = qty;
    }
  }

  const items = PRODUCT_DEFINITIONS.filter((product) => quantities[product.name] > 0).map(
    (product) => {
      const qty = quantities[product.name];
      const discount = ktm ? KTM_DISCOUNT_PER_BOTTLE * qty : 0;
      return {
        productName: product.name,
        sku: product.sku,
        qty,
        unitPrice: product.price,
        unitCost: product.hpp,
        discount,
        lineTotal: qty * product.price - discount,
      };
    },
  );

  if (items.length === 0) {
    issues.push(`Baris ${sourceRow}: tidak ada qty produk yang terjual`);
  }

  const totalQty = Object.values(quantities).reduce((sum, qty) => sum + qty, 0);
  const recordedTotalQty = columns.totalQty !== undefined ? toInteger(raw[columns.totalQty]) : null;
  if (recordedTotalQty !== null && recordedTotalQty !== totalQty) {
    issues.push(
      `Baris ${sourceRow}: Total Qty ${recordedTotalQty} tidak sama dengan jumlah qty ${totalQty}`,
    );
  }

  const subtotal = items.reduce((sum, item) => sum + item.qty * item.unitPrice, 0);
  const discountTotal = toInteger(raw[columns.discount]) ?? 0;
  const total = toInteger(raw[columns.total]);
  const hpp = toInteger(raw[columns.hpp]);
  const profit = columns.profit !== undefined ? toInteger(raw[columns.profit]) : null;

  if (total === null) issues.push(`Baris ${sourceRow}: Total Penjualan tidak valid`);
  if (hpp === null) issues.push(`Baris ${sourceRow}: Total HPP tidak valid`);

  const row = {
    sourceRow,
    sourceSheet,
    legacyId,
    businessDate,
    time,
    occurredAt: `${businessDate}T${time}+07:00`,
    paymentMethod,
    ktm,
    items,
    totalQty,
    subtotal,
    discountTotal,
    total,
    hpp,
    profit,
    amountReceived: paymentMethod === 'CASH' ? total : null,
    changeAmount: paymentMethod === 'CASH' ? 0 : null,
    raw: sanitizeRawRow(raw),
  };

  row.rowHash = hashRow(row);
  row.legacyRef = `${legacyId}|${businessDate}|${row.rowHash.slice(0, 16)}`;
  return row;
}

export function parseSalesWorkbook(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false, raw: true });
  const { name: sheetName, rows, header } = findSalesSheet(workbook);
  const issues = [];
  const sales = [];

  for (let index = header.index + 1; index < rows.length; index += 1) {
    const raw = rows[index];
    const rawId = String(raw[header.columns.id] ?? '').trim();
    if (!rawId) continue;
    if (!/^TRX-/i.test(rawId)) continue;

    const row = buildSaleRow(raw, header.columns, index + 1, sheetName, issues);
    if (row) sales.push(row);
  }

  return { sheetName, headerRow: header.index + 1, rows: sales, issues };
}

export function summarizeSales(rows) {
  const aggregate = {
    transactions: rows.length,
    bottles: 0,
    netSales: 0,
    discount: 0,
    hpp: 0,
    payments: { CASH: 0, QRIS: 0, TRANSFER: 0 },
    quantities: Object.fromEntries(PRODUCT_DEFINITIONS.map((product) => [product.name, 0])),
    byDate: {},
  };

  for (const row of rows) {
    const total = row.total ?? 0;
    const hpp = row.hpp ?? 0;
    const bottles = row.totalQty ?? 0;

    aggregate.bottles += bottles;
    aggregate.netSales += total;
    aggregate.discount += row.discountTotal ?? 0;
    aggregate.hpp += hpp;

    if (row.paymentMethod) {
      aggregate.payments[row.paymentMethod] =
        (aggregate.payments[row.paymentMethod] ?? 0) + total;
    }

    for (const item of row.items ?? []) {
      aggregate.quantities[item.productName] =
        (aggregate.quantities[item.productName] ?? 0) + item.qty;
    }

    const date = (aggregate.byDate[row.businessDate] ??= {
      transactions: 0,
      bottles: 0,
      netSales: 0,
      hpp: 0,
    });
    date.transactions += 1;
    date.bottles += bottles;
    date.netSales += total;
    date.hpp += hpp;
  }

  return aggregate;
}

export function compareBaseline(aggregate, baseline = SALES_BASELINE) {
  const issues = [];
  const check = (label, actual, expected) => {
    if (actual !== expected) issues.push(`Baseline ${label}: ${actual} != ${expected}`);
  };

  check('transaksi', aggregate.transactions, baseline.transactions);
  check('botol', aggregate.bottles, baseline.bottles);
  check('penjualan bersih', aggregate.netSales, baseline.netSales);
  check('diskon', aggregate.discount, baseline.discount);
  check('HPP', aggregate.hpp, baseline.hpp);

  for (const [method, expected] of Object.entries(baseline.payments ?? {})) {
    check(`pembayaran ${method}`, aggregate.payments[method] ?? 0, expected);
  }

  for (const [product, expected] of Object.entries(baseline.quantities ?? {})) {
    check(`qty ${product}`, aggregate.quantities[product] ?? 0, expected);
  }

  for (const [date, expected] of Object.entries(baseline.byDate ?? {})) {
    const actual = aggregate.byDate[date];
    if (!actual) {
      issues.push(`Baseline tanggal ${date}: tidak ada data`);
      continue;
    }
    for (const field of ['transactions', 'bottles', 'netSales', 'hpp']) {
      check(`${date} ${field}`, actual[field], expected[field]);
    }
  }

  const extraDates = Object.keys(aggregate.byDate).filter((date) => !baseline.byDate?.[date]);
  if (extraDates.length > 0) {
    issues.push(`Baseline tanggal tidak terduga: ${extraDates.join(', ')}`);
  }

  return issues;
}

export function validateSalesRows(rows, { baseline = SALES_BASELINE } = {}) {
  const issues = [];
  const seen = new Set();

  for (const row of rows) {
    const label = `Baris ${row.sourceRow ?? '?'}`;
    const key = `${row.businessDate}|${row.legacyId}`;
    if (seen.has(key)) issues.push(`${label}: duplikat ${row.legacyId} pada ${row.businessDate}`);
    seen.add(key);

    if (!isValidDateString(row.businessDate)) {
      issues.push(`${label}: tanggal bisnis tidak valid (${row.businessDate})`);
    }
    if (!['CASH', 'QRIS', 'TRANSFER'].includes(row.paymentMethod)) {
      issues.push(`${label}: metode pembayaran tidak valid (${row.paymentMethod})`);
    }
    if (!Array.isArray(row.items) || row.items.length === 0) {
      issues.push(`${label}: tidak ada item`);
      continue;
    }

    const subtotal = row.items.reduce((sum, item) => sum + item.qty * item.unitPrice, 0);
    const discount = row.items.reduce((sum, item) => sum + item.discount, 0);
    const total = subtotal - discount;
    const hpp = row.items.reduce((sum, item) => sum + item.qty * item.unitCost, 0);
    const qty = row.items.reduce((sum, item) => sum + item.qty, 0);

    if (row.totalQty !== qty) issues.push(`${label}: total qty ${row.totalQty} != ${qty}`);
    if (row.subtotal !== subtotal) issues.push(`${label}: subtotal ${row.subtotal} != ${subtotal}`);
    if (row.discountTotal !== discount) {
      issues.push(`${label}: diskon ${row.discountTotal} != ${discount}`);
    }
    if (row.total !== total) issues.push(`${label}: total ${row.total} != ${total}`);
    if (row.hpp !== hpp) issues.push(`${label}: HPP ${row.hpp} != ${hpp}`);
    if (row.total !== null && row.total !== row.subtotal - row.discountTotal) {
      issues.push(`${label}: total tidak sama dengan subtotal - diskon`);
    }
    if (row.profit !== null && row.profit !== row.total - row.hpp) {
      issues.push(`${label}: profit ${row.profit} != ${row.total - row.hpp}`);
    }
    if (row.ktm && row.discountTotal !== KTM_DISCOUNT_PER_BOTTLE * qty) {
      issues.push(`${label}: diskon KTM ${row.discountTotal} != ${KTM_DISCOUNT_PER_BOTTLE} x ${qty}`);
    }
    if (!row.ktm && row.discountTotal !== 0) {
      issues.push(`${label}: diskon ${row.discountTotal} tanpa flag KTM`);
    }

    for (const item of row.items) {
      const lineTotal = item.qty * item.unitPrice - item.discount;
      if (item.lineTotal !== lineTotal) {
        issues.push(`${label}: line total ${item.productName} ${item.lineTotal} != ${lineTotal}`);
      }
    }
  }

  const aggregate = summarizeSales(rows);
  if (baseline) issues.push(...compareBaseline(aggregate, baseline));

  return { issues, aggregate };
}

export async function importSales(
  db,
  { rows, ownerId, cashierId, sourceFile, sourceHash, logger } = {},
) {
  if (!ownerId || !cashierId) {
    throw new Error('ownerId dan cashierId wajib diisi; jalankan seed:auth terlebih dahulu');
  }
  if (!sourceFile || !sourceHash) {
    throw new Error('sourceFile dan sourceHash wajib diisi');
  }

  const validation = validateSalesRows(rows, { baseline: null });
  if (validation.issues.length > 0) {
    throw new Error(`Data penjualan tidak valid:\n- ${validation.issues.join('\n- ')}`);
  }

  return db.withTransaction(async (tx) => {
    const existingBatch = await tx.query(
      'SELECT id, status FROM import_batches WHERE source_hash = $1',
      [sourceHash],
    );
    if (existingBatch.rows[0]) {
      return {
        skipped: true,
        batchId: existingBatch.rows[0].id,
        status: existingBatch.rows[0].status,
        transactions: rows.length,
      };
    }

    const products = await tx.query(
      `SELECT p.id, p.name, p.sku, h.id AS cost_id, h.unit_cost
       FROM products p
       JOIN product_cost_history h
         ON h.product_id = p.id AND h.status = 'ACTIVE'
       WHERE p.name = ANY($1::text[])`,
      [PRODUCT_DEFINITIONS.map((product) => product.name)],
    );
    const productMap = new Map(products.rows.map((product) => [product.name, product]));

    for (const definition of PRODUCT_DEFINITIONS) {
      const product = productMap.get(definition.name);
      if (!product) {
        throw new Error(
          `Produk ${definition.name} atau HPP aktifnya tidak ditemukan. Jalankan npm run seed:base.`,
        );
      }
      if (Number(product.unit_cost) !== definition.hpp) {
        throw new Error(
          `HPP aktif ${definition.name} = ${product.unit_cost}, diharapkan ${definition.hpp}. ` +
            'Periksa product_cost_history sebelum import.',
        );
      }
    }

    const batch = await tx.query(
      `INSERT INTO import_batches (source_file, source_hash, status, created_by, approved_at)
       VALUES ($1, $2, 'APPROVED', $3, now())
       RETURNING id`,
      [sourceFile, sourceHash, ownerId],
    );
    const batchId = batch.rows[0].id;

    let insertedItems = 0;
    for (const row of rows) {
      const duplicate = await tx.query('SELECT 1 FROM sales WHERE legacy_ref = $1', [
        row.legacyRef,
      ]);
      if (duplicate.rows.length > 0) {
        throw new Error(`Legacy ref sudah ada: ${row.legacyRef}`);
      }

      const sequence = await nextInvoiceSequence(tx, row.businessDate);
      const invoiceNo = `TT-${row.businessDate.replaceAll('-', '')}-${pad(sequence, 4)}`;
      const saleId = randomUUID();

      await tx.query(
        `INSERT INTO sales
           (id, invoice_no, cashier_id, business_date, occurred_at, legacy_ref, subtotal,
            discount_total, total, payment_method, amount_received, change_amount, status,
            ktm, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'POSTED', $13, $3)`,
        [
          saleId,
          invoiceNo,
          cashierId,
          row.businessDate,
          row.occurredAt,
          row.legacyRef,
          row.subtotal,
          row.discountTotal,
          row.total,
          row.paymentMethod,
          row.amountReceived,
          row.changeAmount,
          row.ktm,
        ],
      );

      for (const item of row.items) {
        const product = productMap.get(item.productName);
        await insertSaleItem(tx, {
          sale_id: saleId,
          product_id: product.id,
          product_name_snapshot: item.productName,
          qty: item.qty,
          unit_price: item.unitPrice,
          unit_cost: item.unitCost,
          cost_version_id: product.cost_id,
          discount: item.discount,
          line_total: item.lineTotal,
        });
        insertedItems += 1;
      }

      await tx.query(
        `INSERT INTO import_rows
           (batch_id, source_sheet, row_ref, source_hash, raw_json, status, imported_entity_id)
         VALUES ($1, $2, $3, $4, $5::jsonb, 'IMPORTED', $6)`,
        [
          batchId,
          row.sourceSheet ?? 'Transaksi',
          `row:${row.sourceRow}`,
          row.rowHash,
          JSON.stringify(row.raw),
          saleId,
        ],
      );
    }

    const aggregate = summarizeSales(rows);

    await writeAudit(tx, {
      actorId: ownerId,
      action: 'SALES_IMPORT',
      entity: 'import_batches',
      entityId: batchId,
      after: {
        source_file: sourceFile,
        source_hash: sourceHash,
        transactions: aggregate.transactions,
        items: insertedItems,
        net_sales: aggregate.netSales,
        discount: aggregate.discount,
        hpp: aggregate.hpp,
      },
    });

    await tx.query("UPDATE import_batches SET status = 'IMPORTED' WHERE id = $1", [batchId]);

    const summary = {
      skipped: false,
      batchId,
      transactions: aggregate.transactions,
      items: insertedItems,
      bottles: aggregate.bottles,
      netSales: aggregate.netSales,
      discount: aggregate.discount,
      hpp: aggregate.hpp,
      payments: aggregate.payments,
    };
    logger?.info(summary, 'Historical sales imported');
    return summary;
  });
}
