import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig } from '../src/config/env.js';
import { createLogger } from '../src/config/logger.js';
import { createDb } from '../src/config/db.js';
import {
  importSales,
  parseSalesWorkbook,
  validateSalesRows,
} from '../database/imports/sales.js';

function parseArgs(argv) {
  const args = { file: null, confirm: false };
  for (let index = 2; index < argv.length; index += 1) {
    if (argv[index] === '--file') {
      args.file = argv[index + 1] ?? null;
      index += 1;
    } else if (argv[index] === '--confirm') {
      args.confirm = true;
    }
  }
  return args;
}

function formatIdr(value) {
  return `Rp${new Intl.NumberFormat('id-ID').format(value ?? 0)}`;
}

function printSummary({ sheetName, headerRow, aggregate }) {
  console.log(`Sheet          : ${sheetName} (header row ${headerRow})`);
  console.log(`Transaksi      : ${aggregate.transactions}`);
  console.log(`Botol          : ${aggregate.bottles}`);
  console.log(`Penjualan      : ${formatIdr(aggregate.netSales)}`);
  console.log(`Diskon         : ${formatIdr(aggregate.discount)}`);
  console.log(`HPP            : ${formatIdr(aggregate.hpp)}`);
  console.log(
    `Pembayaran     : ${Object.entries(aggregate.payments)
      .map(([method, amount]) => `${method} ${formatIdr(amount)}`)
      .join(', ')}`,
  );
  console.log('Per tanggal    :');
  for (const [date, value] of Object.entries(aggregate.byDate).sort()) {
    console.log(
      `  ${date}  trx=${String(value.transactions).padStart(2)}  ` +
        `botol=${String(value.bottles).padStart(2)}  ` +
        `net=${formatIdr(value.netSales)}  HPP=${formatIdr(value.hpp)}`,
    );
  }
}

async function runFromCli() {
  const args = parseArgs(process.argv);
  if (!args.file) {
    console.error('Usage: node scripts/import-sales.js --file <Mesin Kasir.xlsx> [--confirm]');
    process.exitCode = 1;
    return;
  }

  const resolved = path.resolve(args.file);
  let buffer;
  try {
    buffer = readFileSync(resolved);
  } catch (error) {
    console.error(`File tidak dapat dibaca: ${resolved} (${error.message})`);
    process.exitCode = 1;
    return;
  }

  const parsed = parseSalesWorkbook(buffer);
  const validation = validateSalesRows(parsed.rows);
  const issues = [...parsed.issues, ...validation.issues];

  printSummary({ ...parsed, aggregate: validation.aggregate });

  if (issues.length > 0) {
    console.error(`\n${issues.length} masalah ditemukan:`);
    for (const issue of issues) console.error(`- ${issue}`);
    process.exitCode = 1;
    return;
  }

  console.log('\nBaseline PRD: OK');

  if (!args.confirm) {
    console.log('DRY RUN - tidak ada data yang ditulis ke database.');
    return;
  }

  const config = loadConfig();
  const logger = createLogger(config);
  const db = createDb({ ...config, logger });

  try {
    const owner = await db.query(
      `SELECT id FROM profiles
       WHERE role = 'OWNER' AND active = true
       ORDER BY created_at, id LIMIT 1`,
    );
    const cashier = await db.query(
      `SELECT id FROM profiles
       WHERE role = 'CASHIER' AND active = true
       ORDER BY created_at, id LIMIT 1`,
    );
    if (!owner.rows[0] || !cashier.rows[0]) {
      throw new Error('Profil OWNER/CASHIER belum ada. Jalankan npm run seed:auth terlebih dahulu.');
    }

    const sourceHash = createHash('sha256').update(buffer).digest('hex');
    const summary = await importSales(db, {
      rows: parsed.rows,
      ownerId: owner.rows[0].id,
      cashierId: cashier.rows[0].id,
      sourceFile: path.basename(resolved),
      sourceHash,
      logger,
    });

    console.log('\nHasil import:');
    console.log(JSON.stringify(summary, null, 2));
    if (summary.skipped) {
      console.log('File ini sudah pernah diimpor; tidak ada perubahan.');
    }
  } finally {
    await db.close();
  }
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  runFromCli().catch((error) => {
    console.error(`Import penjualan gagal: ${error.message}`);
    process.exitCode = 1;
  });
}
