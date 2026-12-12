# Migration and Seed Guide

## Commands

```bash
npm ci
npm run migrate       # apply pending SQL migrations
npm run seed:demo     # optional synthetic demo data
```

`npm run migrate` requires `DATABASE_URL`. It validates environment configuration, takes a PostgreSQL advisory lock to prevent concurrent runners, and applies each pending file in `database/migrations/` inside its own transaction. Applied versions are recorded in `schema_migrations`.

## Rules

- Migrations are forward-only in every deployed environment. Never edit a file that has already been applied; add a new numbered migration.
- Use a dedicated migration role with DDL privileges. The runtime role should only have the DML privileges it needs.
- Test every migration on a separate database before production. The test suite applies all migrations to an isolated embedded PostgreSQL instance.
- Do not run destructive schema resets at application startup.
- Back up the database and verify restore before a production migration.

## Supabase setup

1. Create the Supabase project and copy the direct/pooler PostgreSQL connection string into `DATABASE_URL`.
2. Set `DATABASE_SSL=auto` (remote hosts use TLS) and keep certificate verification enabled in production.
3. Run `npm run migrate`.
4. Create auth users through the Supabase Admin API/dashboard. There is no public registration.
5. Insert or update the matching `profiles` rows (`id` = auth user id, role, active).
6. Enable RLS on business tables and do not grant `anon`/`authenticated` direct table access.

## Demo seed

`npm run seed:demo` inserts:

- Three labeled demo profiles (`Owner Demo`, `Kasir Demo`, `Finance Demo`) unless they already exist.
- Three products with historical master HPP labeled as demo (`7496`, `8092`, `10591`).
- Seven ingredient master rows with computed decimal unit costs.
- Three cash accounts with `opening_confirmed = false`.

It intentionally does not create sales, stock balances, cash openings, or approved recipes. Demo data is labeled and must not be treated as live costing. Stock/cash modules remain unconfigured until the owner approves physical counts and opening balances.

On Supabase, `profiles.id` has an FK to `auth.users`. If the demo profile insert fails, create the three auth users first and rerun with their UUIDs:

```bash
SEED_OWNER_ID=<uuid> SEED_CASHIER_ID=<uuid> SEED_FINANCE_ID=<uuid> npm run seed:demo
```

Never commit real auth passwords, service-role keys, or the original financial workbooks.

## Real master data seed

`npm run seed:auth` creates (or reuses) three Supabase Auth users and upserts the matching profiles:

- `owner@teatime.local` / `kasir@teatime.local` / `finance@teatime.local`
- password from `SEED_PASSWORD`, default `teatime123` for development only
- override emails with `SEED_OWNER_EMAIL`, `SEED_CASHIER_EMAIL`, `SEED_FINANCE_EMAIL`

`npm run seed:base` then inserts the non-demo master data: three products, seven ingredients, three cash accounts, and active legacy cost versions (Original 7.189, Camomile 8.092, Valerian 7.000). Stock and cash openings stay unconfirmed.

## Historical sales import

`Mesin Kasir.xlsx` is imported as a sales ledger only:

```bash
npm run import:sales -- --file "C:\path\Mesin Kasir.xlsx"            # dry run
npm run import:sales -- --file "C:\path\Mesin Kasir.xlsx" --confirm  # write
```

Rules:

- Dry run parses the workbook, validates every row, and reconciles against the approved baseline (46 transactions, 69 bottles, Rp1.196.000 net, Rp10.000 discount, Rp547.512 HPP, QRIS Rp896.000 + cash Rp300.000).
- The importer aborts without writing if any row or aggregate differs.
- `--confirm` writes `import_batches`, `import_rows`, `sales`, and `sale_items` in one transaction. It intentionally does not create `cash_movements` or `stock_movements`.
- New invoice numbers use `TT-YYYYMMDD-XXXX`; the original invoice, date, and row hash are stored in `sales.legacy_ref` with a unique index for idempotency.
- Workbook files in `database/imports/` are gitignored. Never commit the original financial workbooks.

## Private storage

1. Create a private Supabase Storage bucket named by `STORAGE_BUCKET` (default `attachments`).
2. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` for server-side upload/signed URL. The service-role key is not used for normal database access and never reaches the client.
3. Allowlist JPEG/PNG/PDF, validate file signatures server-side, and keep the default 5 MB limit (`MAX_UPLOAD_BYTES`).
4. Signed URL TTL is 5 minutes. Storage paths are random and are not returned to clients.
5. If the DB insert fails after upload, the service removes the orphan object best-effort.

## Import dry run

```bash
node scripts/import-dry-run.js --file path/to/sales.csv
```

The dry-run parser validates date, invoice, SKU, quantity, unit price and discount, then prints row/invoice/bottle/total summaries. It opens no database connection and writes nothing. Required CSV columns: `date,invoice_no,sku,qty,unit_price`; optional: `discount`. See `database/imports/README.md`.

Live import remains disabled pending owner approval of cutoff, opening stock, cash opening, HPP policy, and payment status.

## Importing the spreadsheets

The migration plan in `docs/PRD.md` section 19 is staged, not automatic:

1. Archive the original workbooks privately and record fingerprints.
2. Run a dry-run importer that stages `import_batches`/`import_rows` without production writes.
3. Reconcile the known November cashier/financial recap discrepancy and de-duplicate expense/journal entries.
4. Obtain owner approval for cutoff, opening stock, cash opening, HPP policy and payment status.
5. Import transactionally with source hashes and a private staging area; verify counts/totals against the approved baseline before declaring success.

No live import is enabled by this repository yet. Do not create fake opening balances to make reports look complete.
