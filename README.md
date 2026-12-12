# Tea Time POS API

Backend REST API untuk Tea Time POS: Express.js + PostgreSQL (Supabase), verifikasi Supabase Auth, private storage, dan `/api/v1` sebagai sumber kebenaran transaksi, HPP, stok, kas, serta laporan.

## Status implementasi

Fondasi P0 dan modul P1 utama sudah diimplementasikan dan diuji otomatis:

- Auth Supabase JWT, profil/role (`OWNER`, `CASHIER`, `FINANCE`), permission matrix, `/me`.
- Master produk dan bahan dengan kalkulasi unit cost decimal serta validasi konversi satuan.
- Resep versi draft, kalkulasi HPP, approval owner atomik, satu cost version aktif, histori HPP.
- Checkout POS atomic dan idempotent, snapshot harga/HPP, KTM per botol, pembayaran tunai/non-tunai, stok, kas, audit.
- Riwayat penjualan, receipt role-safe, void owner dengan reversal kas/stok yang aman diulang.
- Expense draft/post/reverse, kategori, business settings role-safe.
- Dashboard, sales report, profit & loss, cash flow, capital report, export CSV dengan kebijakan event date.
- Inventory ledger/balance, adjustment owner-only dengan optimistic check.
- Purchase draft, penerimaan penuh, pembayaran penuh dengan status terpisah.
- Production batch draft/post dengan pemakaian bahan aktual dan output produk jadi.
- Member, capital contribution, buku kas.
- Attachment privat (JPEG/PNG/PDF) dengan validasi signature dan signed URL 5 menit.

Total 139 test otomatis di 21 file (unit, integration PostgreSQL embedded, dan contract OpenAPI). Lihat `docs/TESTING.md`.

## Stack

Node.js 22+, Express 4, PostgreSQL/Supabase (`pg`), Zod, `jose` untuk verifikasi JWT, Pino, Supabase Storage, Vitest + Supertest + PGlite.

## Menjalankan

```bash
npm ci
cp .env.example .env
npm run migrate
npm run seed:demo
npm run dev
```

Script tersedia:

| Command | Kegunaan |
|---|---|
| `npm run dev` | Server dengan watch |
| `npm start` | Server production |
| `npm run migrate` | Migration SQL dengan advisory lock dan tracking `schema_migrations` |
| `npm run seed:demo` | Seed data demo sintetis berlabel |
| `npm run seed:auth` | Buat 3 auth user Supabase + profil owner/kasir/finance |
| `npm run seed:base` | Seed master data asli (3 produk, 7 bahan, 3 akun kas) |
| `npm run seed:initial` | `seed:auth` lalu `seed:base` |
| `npm run import:sales -- --file <xlsx>` | Dry run import penjualan; tambah `--confirm` untuk menulis |
| `npm run lint` | ESLint |
| `npm test` | Unit + integration + contract tests |
| `npm run check:secrets` | Scan file tracked untuk secret umum |
| `npm run import:dry-run -- --file <csv>` | Dry run import penjualan, tanpa menulis DB |

## Konfigurasi environment

Semua variabel ada di `.env.example`. Wajib:

- `DATABASE_URL` — koneksi PostgreSQL/Supabase (TLS otomatis untuk host remote).
- `SUPABASE_URL` — untuk JWKS `${SUPABASE_URL}/auth/v1/.well-known/jwks.json`.
- `SUPABASE_JWT_AUDIENCE` (default `authenticated`).

Opsional: `SUPABASE_JWT_SECRET` (legacy HS256), `SUPABASE_SERVICE_ROLE_KEY` (hanya storage/admin), `STORAGE_BUCKET` (default `attachments`), `CORS_ORIGINS`, `TRUST_PROXY`.

Backend tidak membuat password sendiri. Access token diterbitkan Supabase Auth dan diverifikasi signature/issuer/audience/expiry; profil aktif dan role dibaca server-side dari tabel `profiles`.

## Autentikasi dan role

1. Buat user melalui Supabase Auth (tidak ada registrasi publik).
2. Insert `profiles` dengan `id` = auth user id dan role yang disetujui.
3. Frontend mengirim `Authorization: Bearer <access-token>`.

| Capability | OWNER | CASHIER | FINANCE |
|---|---|---|---|
| Checkout | Ya | Ya | Tidak |
| Sales list/detail | Semua | Milik sendiri | Semua |
| Produk/Bahan | CRUD/baca | Baca produk aktif | Baca |
| HPP/resep | Kelola | Tidak | Baca |
| Inventory | Kelola | Availability | Baca |
| Purchase/expense/capital/cash | Kelola | Tidak | Kelola/baca |
| Void dan settings write | Ya | Tidak | Tidak |
| Production | Ya | Tidak | Tidak |
| Dashboard/report biaya | Ya | Dashboard milik sendiri tanpa HPP | Ya |

## Endpoint

Base URL Flutter: `https://<host>/api/v1` (variabel `API_BASE_URL` sudah memuat `/api/v1`).

```bash
curl https://<host>/api/v1/health
curl -H "Authorization: Bearer $TOKEN" https://<host>/api/v1/me
```

Kontrak lengkap dan contoh schema ada di `docs/openapi.yaml` (divalidasi otomatis oleh contract test). Kelompok endpoint:

- System: `GET /health`, `GET /me`, `GET/PATCH /settings`.
- Master: `/products`, `/ingredients`.
- Costing: `/products/{id}/recipes`, `/products/{id}/cost-history`, `/recipes/{id}`.
- POS: `POST /sales/checkout`, `GET /sales`, `GET /sales/{id}`, `POST /sales/{id}/void`.
- Inventory: `GET /inventory`, `GET /inventory/movements`, `POST /inventory/adjustments`.
- Purchasing: `/purchases`, `receive`, `payments`.
- Production: `/production`, `/production/{id}`, `/production/{id}/post`.
- Finance: `/expenses`, `/expense-categories`, `/members`, `/capital`, `/cash/accounts`, `/cash/movements`.
- Reporting: `/dashboard`, `/reports/sales`, `/reports/profit-loss`, `/reports/cash-flow`, `/reports/capital`, `/reports/export`.
- Attachments: `POST /attachments`, `GET /attachments/{id}/url`.

### Idempotency

`Idempotency-Key` (UUID) wajib untuk checkout, void, expense post/reverse, purchase receive/payment, production post, inventory adjustment, dan capital contribution. Key yang sama dengan payload sama mengembalikan hasil pertama; payload berbeda menghasilkan `409 IDEMPOTENCY_CONFLICT`.

### Kebijakan laporan

Void dicatat sebagai event negatif pada tanggal void, sedangkan penjualan asli tetap terlihat sebagai `VOID` pada history. Ringkasan menyertakan `posted_count` dan `void_count`. Laporan kas mengikuti tanggal uang diterima/dibayar. Nilai yang belum dapat dihitung mengembalikan `null` dan status `UNCONFIGURED`, bukan nol palsu.

## Demo seed

`npm run seed:demo` membuat tiga profil demo, tiga produk, tujuh bahan, dan tiga cash account. HPP master historis diberi label demo. Stok dan saldo awal kas sengaja tidak diaktifkan.

Pada Supabase, `profiles.id` memiliki FK ke `auth.users`. Buat auth user terlebih dahulu, lalu jalankan:

```bash
SEED_OWNER_ID=<uuid> SEED_CASHIER_ID=<uuid> SEED_FINANCE_ID=<uuid> npm run seed:demo
```

## Data bisnis asli dan riwayat penjualan

Untuk database operasional, gunakan seed non-demo:

```bash
npm run migrate
npm run seed:auth      # owner@teatime.local, kasir@teatime.local, finance@teatime.local
npm run seed:base      # 3 produk, 7 bahan, 3 akun kas, HPP master kasir historis
npm run import:sales -- --file "path/Mesin Kasir.xlsx"            # dry run
npm run import:sales -- --file "path/Mesin Kasir.xlsx" --confirm  # tulis
```

`seed:auth` memakai `SUPABASE_SERVICE_ROLE_KEY` dan password `SEED_PASSWORD` (default development). Import hanya menulis `sales` + `sale_items`, tanpa mutasi kas/stok, dan wajib lolos rekonsiliasi baseline 46 transaksi, 69 botol, Rp1.196.000, HPP Rp547.512. Workbook asli tidak di-commit; `database/imports/*.xlsx` diabaikan Git.

## Testing

```bash
npm run lint
npm test
npm run check:secrets
```

Integration test memakai PostgreSQL embedded (PGlite), sehingga migration, constraint, transaksi, dan route diuji tanpa Docker. Test tidak menyentuh database production. Detail cakupan dan batasan ada di `docs/TESTING.md`.

## Dokumentasi

- `docs/PRD.md` — product requirements backend.
- `docs/openapi.yaml` — kontrak REST API.
- `docs/DATABASE.md` — schema, invariant, RLS/backup.
- `docs/MIGRATION.md` — migration, seed, storage, import.
- `docs/TESTING.md` — strategi dan cakupan pengujian.
- `database/imports/README.md` — dry run migrasi spreadsheet.

## Batasan dan keputusan yang masih digerbang owner

- Live import spreadsheet belum diaktifkan; gunakan dry run dan approval owner.
- Partial receipt/payment pembelian belum didukung (full-only MVP).
- QRIS settlement, lot/expiry/FEFO, komisi aktual, admin user, dan actual costing belum diimplementasikan (P2/kebijakan).
- Kebijakan refund/return, eligibility KTM, opening stock, dan opening kas harus disetujui owner sebelum go-live.
- Stok dan kas tetap `DISABLED`/`UNCONFIGURED` sampai opening balance dikonfirmasi.

## Deployment

Jalankan `npm run migrate` sebagai langkah rilis terpisah (bukan reset otomatis saat startup), gunakan HTTPS, secret manager, role database minimal, backup terjadwal, dan uji restore. Health endpoint mengembalikan 503 jika database tidak siap. Rollback aplikasi dilakukan dengan deploy versi sebelumnya; migration bersifat forward-only dan harus direncanakan dengan backup.
