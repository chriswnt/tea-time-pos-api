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

## Importing the spreadsheets

The migration plan in `docs/PRD.md` section 19 is staged, not automatic:

1. Archive the original workbooks privately and record fingerprints.
2. Run a dry-run importer that stages `import_batches`/`import_rows` without production writes.
3. Reconcile the known November cashier/financial recap discrepancy and de-duplicate expense/journal entries.
4. Obtain owner approval for cutoff, opening stock, cash opening, HPP policy and payment status.
5. Import transactionally with source hashes and a private staging area; verify counts/totals against the approved baseline before declaring success.

No live import is enabled by this repository yet. Do not create fake opening balances to make reports look complete.
