# Testing Guide

## Commands

```bash
npm test                 # unit + integration + contract tests
npm run test:watch
npm run test:integration
npm run lint
npm run check:secrets
```

The integration suite uses `@electric-sql/pglite`, an in-process PostgreSQL build, so migrations, constraints, transactions, and routes are exercised without Docker or a local database. Each test file owns an isolated database; nothing touches production. Supabase Auth and Storage are replaced with injectable test doubles. `tests/contract/openapi.test.js` validates `docs/openapi.yaml` with Swagger Parser.

Current status: **139 tests passing** across 21 test files (unit, integration, contract).

## Coverage

- Foundation: health readiness, 503 on database failure, JSON errors, request ID, route 404.
- Auth/permissions: missing/invalid/expired token, inactive account, missing profile, role projections.
- Database: all six migrations, expected tables, singleton settings/categories, unique SKU, single active cost version, append-only audit, migration tracking, seed idempotency.
- Products: create/update/list pagination/search, duplicate SKU, mass-assignment rejection, cashier active-only projection, active HPP visibility, safe delete/deactivate.
- Ingredients: decimal unit cost (`43320/500 = 86.64`), kg→g and explicit conversion, g→ml rejection, zero-cost guard, recalculation, referenced deactivate, base-unit lock.
- Recipes/HPP: draft versioning, decimal calculation and single rounding, fingerprint/revision conflicts, approval side effects, active/superseded cost version, inactive ingredient blocking, duplicate items, unit conversion.
- Checkout: totals, KTM, cash change, QRIS confirmation, price change, insufficient cash, HPP-not-approved, idempotent replay/conflict, cashier-safe projection, stock deduction/insufficient/unconfigured, cash movement when configured, validation and role guards.
- Sales/void: role-scoped history and detail, filters, date validation, owner-only void, stock/cash reversal exactly once, replay safety, refund-account guard.
- Settings/expenses: safe settings projection, optimistic revision, validation; draft CRUD, post/reverse, cash movement exactly once, inactive category/account, idempotency.
- Reports: event-based void treatment, HPP/gross profit, P&L expense reversal netting, cash flow configured/unconfigured, capital report, dashboard role scope, CSV output and formula injection sanitisation.
- Inventory: disabled/unconfigured status, cashier availability-only projection, low-stock filter, adjustment version/idempotency guards, immutable movement list.
- Purchases: draft totals, no stock/cash until receipt/payment, unit conversion, receive exactly once, full payment, independent status, insufficient/partial rejection.
- Production: draft/auto-derived ingredients, actual usage posting, stock input/output atomicity, insufficient stock rollback, no-good batch policy guard, idempotency, owner-only access.
- Finance: members, capital posted once to cash (not revenue), confirmed account requirement, cash accounts configuration status, cash ledger filters.
- Attachments: signature/MIME validation, private random path, signed URL, role/entity scope, file-size limit, no storage path leakage.
- OpenAPI: valid document and complete implemented path inventory.

## PRD acceptance mapping

The table below reflects implemented/covered behavior. A scenario is marked complete only when an automated test exists.

- BE-T01 health; T02/T03 auth; T04/T05 role isolation.
- T06–T10 product CRUD and safe delete/deactivate.
- T11–T15 unit cost, conversion guards, missing cost, single active HPP.
- T16–T29 checkout totals/KTM/payment/price change/idempotency/snapshot/stock/rollback behavior.
- T30 void replay safety.
- T31/T32 expense draft/post/reverse.
- T33–T35 purchase draft/receive/pay separation.
- T36–T38 production rollback/posting and finished-goods separation (sale of produced bottle follows the normal product stock path).
- T39 stock adjustment stale version.
- T40 capital deposit increases cash, not revenue.
- T41 business date Jakarta used in reports/checkout.
- T44 unauthorized/oversized attachment.
- T45 CSV vs JSON filters/totals share services.
- T46 unconfigured stock/cash returns status/null, not fake zero.
- T47 parameterized search and enum/date validation.
- T49 dependency failure maps to 503 in health.

## Not yet executed (documented limitations)

- Real concurrent checkout/approval against multiple PostgreSQL clients (PGlite serializes connections). Logic uses row locks and unique constraints, but a staging concurrency test is still required.
- Actual Supabase project integration, storage staging upload, HTTPS staging endpoint, backup restore drill, and owner UAT.
- Live spreadsheet import and historical baseline reconciliation.
- Partial purchase receipt/payment, QRIS settlement, lot/expiry/FEFO, commission, and user admin scenarios (not implemented).

## Test data rules

- Use synthetic UUIDs, products, sales, and users only.
- Never copy original financial workbooks into the repository.
- Never use production credentials in tests.
- Tests that mutate a database must use an isolated test database.
- Record environment and timestamp when a scenario is verified manually; do not report unexecuted tests as passed.
