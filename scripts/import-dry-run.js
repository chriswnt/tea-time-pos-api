import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isValidDateString } from '../src/utils/date.js';

function parseArgs(argv) {
  const args = { file: null };
  for (let index = 2; index < argv.length; index += 1) {
    if (argv[index] === '--file') {
      args.file = argv[index + 1];
      index += 1;
    }
  }
  return args;
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inQuotes) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (char !== '\r') {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((entry) => entry.some((value) => value.trim() !== ''));
}

function toInteger(value) {
  if (!/^\d+$/.test(String(value).trim())) return null;
  return Number(value);
}

function main() {
  const args = parseArgs(process.argv);
  if (!args.file) {
    console.error('Usage: node scripts/import-dry-run.js --file <sales.csv>');
    process.exit(1);
  }

  const filePath = path.resolve(args.file);
  const rows = parseCsv(readFileSync(filePath, 'utf8'));
  if (rows.length < 2) {
    console.error('CSV kosong atau tidak memiliki data.');
    process.exit(1);
  }

  const headers = rows[0].map((header) => header.trim());
  const required = ['date', 'invoice_no', 'sku', 'qty', 'unit_price'];
  const missing = required.filter((header) => !headers.includes(header));
  if (missing.length > 0) {
    console.error(`Kolom wajib tidak ditemukan: ${missing.join(', ')}`);
    process.exit(1);
  }

  const issues = [];
  const invoices = new Set();
  const products = new Map();
  let bottles = 0;
  let gross = 0;
  let discountTotal = 0;

  for (let index = 1; index < rows.length; index += 1) {
    const rowNumber = index + 1;
    const values = Object.fromEntries(
      headers.map((header, column) => [header, rows[index][column] ?? '']),
    );

    if (!isValidDateString(values.date.trim())) {
      issues.push(`Baris ${rowNumber}: tanggal tidak valid (${values.date})`);
    }
    if (!values.invoice_no.trim()) {
      issues.push(`Baris ${rowNumber}: invoice_no kosong`);
    }
    if (!values.sku.trim()) {
      issues.push(`Baris ${rowNumber}: sku kosong`);
    }

    const qty = toInteger(values.qty);
    const unitPrice = toInteger(values.unit_price);
    const discount = values.discount ? toInteger(values.discount) : 0;

    if (qty === null || qty <= 0) {
      issues.push(`Baris ${rowNumber}: qty harus integer positif`);
    }
    if (unitPrice === null || unitPrice < 0) {
      issues.push(`Baris ${rowNumber}: unit_price harus integer >= 0`);
    }
    if (discount === null || discount < 0) {
      issues.push(`Baris ${rowNumber}: discount harus integer >= 0`);
    }

    if (qty !== null && unitPrice !== null && discount !== null && discount <= qty * unitPrice) {
      invoices.add(values.invoice_no.trim());
      bottles += qty;
      gross += qty * unitPrice;
      discountTotal += discount;
      products.set(values.sku.trim(), (products.get(values.sku.trim()) ?? 0) + qty);
    }
  }

  console.log('DRY RUN — tidak ada data yang ditulis ke database.');
  console.log(`File        : ${filePath}`);
  console.log(`Baris data  : ${rows.length - 1}`);
  console.log(`Invoice     : ${invoices.size}`);
  console.log(`Botol       : ${bottles}`);
  console.log(`Gross       : Rp${gross}`);
  console.log(`Diskon      : Rp${discountTotal}`);
  console.log(`Net         : Rp${gross - discountTotal}`);
  console.log(`Produk      : ${[...products.entries()].map(([sku, qty]) => `${sku}=${qty}`).join(', ')}`);

  if (issues.length > 0) {
    console.error(`\n${issues.length} issue ditemukan:`);
    for (const issue of issues) console.error(`- ${issue}`);
    process.exit(1);
  }

  console.log('\nTidak ada issue struktural. Import tetap memerlukan approval owner dan cutoff.');
}

main();
