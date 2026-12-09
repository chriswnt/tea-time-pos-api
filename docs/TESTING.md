# Testing Guide

## Commands

```bash
npm test                 # unit + integration tests
npm run test:watch
npm run test:integration # integration folder only
npm run lint
```

The integration suite uses `@electric-sql/pglite`, an in-process PostgreSQL build, so migrations and SQL constraints run without Docker or a local database. Each test file owns an isolated database; nothing touches production. Tests that need a real external Supabase project are not run automatically.

## Current coverage

- HTTP foundation: health readiness, 503 when the database fails, JSON 404, malformed JSON mapping, request-id propagation.
- Database migrations: all six migrations apply, tables exist, singleton settings/categories seed, SKU uniqueness, one active cost version, audit append-only.
- Migration runner: tracking applied versions exactly once.
- Demo seed: labeled products/costs/ingredients, cash opening remains unconfirmed, idempotent rerun.

Business tests are added with each module: pricing/discount/change, HPP and unit conversion, checkout idempotency and rollback, void, expenses, reporting, inventory ledger, purchasing, production, capital/cash, attachments and CSV export.

## PRD acceptance mapping

The PRD acceptance table (BE-T01..BE-T50) is implemented incrementally. A scenario is marked complete only after an automated test or a recorded manual run exists. P0 covers:

- BE-T01 health, T02/T03 auth, T04/T05 role isolation.
- T06..T10 product CRUD/delete policy.
- T11..T15 ingredient costs, blocking issues, single active HPP.
- T16..T29 checkout totals, KTM, payment validation, price changes, idempotent replay/conflict, stock race policy, rollback, snapshots.
- T30 void replay.
- T31/T32 expenses.
- T41 business-date boundary.
- T45 report CSV parity, T46 unconfigured status, T47 injection/sort safety, T49 dependency failure.

## Test data rules

- Use synthetic UUIDs, products, sales and users only.
- Never copy the original financial workbooks into the repository.
- Never use production credentials in tests.
- Tests that mutate a database must use a database separate from production; destructive reset helpers are allowed only in the isolated test database.
- Record environment and timestamp when a scenario is verified manually; do not report unexecuted tests as passed.
