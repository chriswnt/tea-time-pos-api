# Tea Time POS — Backend Product Requirements Document

**Repository:** `tea-time-pos-api`  
**Version:** 1.0 — Draft implementasi, 8 Desember 2026  
**Companion repository:** `tea-time-pos-mobile` (Flutter / Dart / Provider)  
**Stack:** Node.js LTS, Express.js, Supabase PostgreSQL, Supabase Auth, REST API JSON

Dokumen khusus AI coding agent backend. Dasar: `Tea_Time_POS_PRD.md` dan `Tea_Time_POS_Frontend_PRD.md`, terutama bagian 20 kontrak integrasi frontend. Baseline bisnis berasal dari PRD utama yang telah menganalisis Mesin Kasir.xlsx dan Financial Tea Time.xlsx; dokumen ini bukan audit workbook baru. Semua endpoint dan schema adalah spesifikasi implementasi, bukan klaim API yang telah berjalan. Keputusan teknis tambahan dan celah kontrak frontend ditandai pada bagian 12 dan 24. Jangan mengubah aturan bisnis yang belum disetujui owner secara diam-diam.

## 1. Product overview dan batas repository

Tea Time POS adalah sistem internal pengelolaan penjualan minuman, HPP, pembelian, produksi, stok dan keuangan. Backend merupakan sumber kebenaran tunggal untuk transaksi, kalkulasi, laporan, izin pengguna dan integritas data. Tujuan utamanya: satu kali pencatatan, tidak ada duplikasi mutasi, histori harga dan biaya terlindungi, dan laporan konsisten dengan ledger.

```text
tea-time-pos-mobile                tea-time-pos-api
Flutter / Supabase Auth -- HTTPS --> Express REST API
                                |-- Auth verification / permissions
                                |-- Business services / validation
                                |-- PostgreSQL transactions (Supabase)
                                |-- Private Storage (attachments)
```

Frontend mengirim ID dan kuantitas, menampilkan preview dan response API; server menentukan harga, biaya, stok, status, kas, dan laporan. Jangan membuat proyek Flutter, widget, atau UI dalam repository backend. Tidak ada akses database langsung dari Flutter. Supabase Auth menerbitkan token; Express memverifikasi token, bukan membuat sistem password sendiri.

| Rilis | Scope | Release gate |
|---|---|---|
| P0 | Auth, produk, bahan, resep/HPP, POS, receipt, void, expense, dashboard, sales report, settings baca | Core POS UAS dengan API dan database nyata |
| P1 | Pembelian, persediaan, produksi, modal, kas, laba rugi, attachment dasar, pengaturan, migrasi lengkap | Pengganti kedua spreadsheet setelah validasi owner |
| P2 | Expiry/lot, FEFO, QRIS settlement, komisi aktual, ekspor lanjutan dan admin pengguna opsional | Kebijakan bisnis dan kebutuhan disetujui |

Audit, snapshot, authorization, idempotency dan database migration wajib sejak P0. Di luar scope: e-commerce, multi-outlet, payroll, payment gateway, full double-entry accounting, sinkronisasi offline checkout. PDF dapat dibuat frontend dari data sah; backend menyediakan sumber data dan CSV bila tersedia.

## 2. Data bisnis referensi

| Produk | Harga jual | HPP master kasir | HPP resep (bulat) |
|---|---:|---:|---:|
| Original | 15000 | 7189 | 7496 |
| Susu Camomile | 18000 | 8092 | 8092 |
| Susu Valerian | 15000 | 7000 | 10591 |

Diskon KTM: referensi Rp2.000 per botol. Eligibility dan nilai aktif harus dikonfirmasi. HPP berbeda antarfile, jangan mengaktifkan otomatis. Seed demo dapat menggunakan biaya master historis dengan label demo. Produksi/live costing memerlukan persetujuan HPP dan konversi resep.

Baseline historis (19 Nov–5 Des 2026): 46 baris transaksi ber-ID, 69 botol (12 Original, 57 Camomile, 0 Valerian), penjualan bersih Rp1.196.000, diskon Rp10.000, HPP Rp547.512, laba kotor Rp648.488, QRIS Rp896.000 dan tunai Rp300.000. Ini cakupan file kasir, bukan seluruh keuangan usaha. Gunakan fixture privat berizin; jangan commit spreadsheet asli ke GitHub.

## 3. Technology stack dan arsitektur

| Komponen | Keputusan |
|---|---|
| Runtime | Node.js LTS yang kompatibel; pin saat setup |
| Framework | Express.js |
| Database | Supabase PostgreSQL |
| Data access | `pg` / parameterized SQL, satu client per transaction |
| Auth | Supabase Auth, verifier JWT tepercaya sesuai signing configuration proyek |
| Validation | Zod atau validator schema setara (usulan Zod) |
| Money/cost | Integer rupiah dan decimal arithmetic untuk biaya pecahan; jangan gunakan float untuk nilai final |
| API contract | OpenAPI berversi, JSON schema, Swagger UI opsional di dev |
| Test | Node test runner atau Vitest/Jest + Supertest, PostgreSQL test terisolasi |
| Storage | Supabase Storage private bucket |
| Logging | Structured logs, request ID, redaction |
| Deployment | Backend host HTTPS independen, Supabase cloud |

Pilih versi stabil kompatibel; commit lockfile. Gunakan JavaScript ESM secara konsisten (usulan); jangan mencampur CommonJS dan ESM tanpa alasan. Route → middleware → controller → service → repository → database. Controller hanya mengurus HTTP dan DTO; service mengelola invariant, transaksi, permission berbasis resource; repository tidak membuka transaksi sendiri jika menerima transaction client.

```text
tea-time-pos-api/
├── src/
│   ├── app.js                 # Express app factory (tanpa listen)
│   ├── server.js              # bootstrap, listen, graceful shutdown
│   ├── config/                # env, db pool, supabase
│   ├── routes/                # v1 router dan modul
│   ├── controllers/           # HTTP handlers
│   ├── services/              # business logic dan transaction boundaries
│   ├── repositories/          # SQL/data access
│   ├── middlewares/           # auth, permission, validation, rate limit, request id
│   ├── validators/            # request schemas
│   ├── serializers/           # DTO, role-safe projection
│   ├── errors/                # AppError, error codes, global handler
│   └── utils/                 # decimal, date, pagination, idempotency
├── database/
│   ├── migrations/            # versioned SQL
│   ├── seeds/                 # synthetic demo fixtures
│   └── imports/               # dry-run / reconciliation scripts
├── tests/
│   ├── unit/
│   ├── integration/
│   ├── contract/
│   └── fixtures/
├── docs/
│   ├── PRD.md
│   ├── openapi.yaml
│   ├── DATABASE.md
│   ├── MIGRATION.md
│   └── TESTING.md
├── .env.example
├── .gitignore
├── package.json
├── package-lock.json
└── README.md
```

## 4. Environment dan konfigurasi

```dotenv
NODE_ENV=development
PORT=3000
DATABASE_URL=
SUPABASE_URL=
SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SERVICE_ROLE_KEY=
BUSINESS_TIMEZONE=Asia/Jakarta
LOG_LEVEL=info
```

Service-role key hanya bila benar-benar perlu untuk storage/admin, bukan default akses semua operasi; secret disimpan di secret manager hosting. JWT verifier memakai trusted issuer, audience, algorithm allowlist dan signing keys dari proyek Supabase. Jangan mempercayai token yang hanya di-decode. Gunakan koneksi database sesuai pool/hosting, TLS dan verifikasi sertifikat; pilih konfigurasi driver/pool yang cocok. Startup memvalidasi env, tidak mencetak secret. Test menggunakan DB yang berbeda dari production dan guard untuk mencegah destructive reset.

`GET /api/v1/health` publik, return status minimal, 503 jika readiness gagal, tanpa kredensial. Graceful shutdown menghentikan request baru dan menutup pool. CORS allowlist jika ada web client, bukan mekanisme auth; Android tidak bergantung pada CORS. Batasi payload dan request rate.

## 5. Authentication, permissions dan privacy

Flutter login/refresh/logout menggunakan Supabase Auth SDK. Backend menerima `Authorization: Bearer <access-token>`, memverifikasi signature/issuer/audience/expiry, mengambil `profiles` berdasar subject, memeriksa akun aktif dan role server-side. Jangan menerima cashier_id, role, actor_id atau owner_id arbitrer dari client sebagai identitas request. `/me` mengembalikan profil dan permission. 401 untuk token gagal, 403 untuk profil nonaktif/izin tidak cukup.

| Capability | OWNER | CASHIER | FINANCE (opsional) |
|---|---|---|---|
| Checkout / receipt | Ya | Ya | Tidak checkout |
| Sales list/detail | Semua | Milik sendiri | Semua |
| Products | CRUD | Baca aktif | Baca |
| HPP/margin/recipe costs | Ya | Tidak | Baca sesuai izin |
| Ingredients/recipe approval | Kelola | Tidak | Baca sesuai izin |
| Inventory | Kelola | Ketersediaan saja | Baca |
| Production | Kelola | Tidak | Tidak |
| Purchase, expense, capital | Kelola | Tidak | Kelola |
| Cash and financial report | Ya | Tidak | Ya |
| Void sale / business settings write | Ya | Tidak | Tidak |
| Admin user | Ya | Tidak | Tidak |

Gunakan explicit allowlist untuk DTO kasir, tidak sekadar menghapus `hpp` dari payload yang sudah terserialisasi; termasuk nested items, analytics, audit, export dan error. Dashboard kasir hanya penjualan yang diizinkan. Route `/settings` GET bagi kasir hanya subset aman (diskon, metode pembayaran, inventory policy, brand). Enforce ownership pada detail, attachment dan history. Finance role opsional; P0 Owner + Cashier. Akun dibuat dengan prosedur admin tepercaya; tidak ada registrasi publik. Role dalam DB bukan data bebas edit client. Aktifkan RLS pada tabel Supabase yang dapat diakses Data API; jangan grant role anon/authenticated akses data bisnis langsung. DB role backend minimal, migration role terpisah. Jangan berasumsi RLS melindungi koneksi yang memiliki bypass privilege.

## 6. Database design — data dictionary

UUID internal; timestamp server TIMESTAMPTZ UTC; `business_date DATE` Asia/Jakarta; legacy `occurred_at` boleh null jika waktu tidak diketahui. Rupiah transaksi BIGINT (integer aman bagi JSON: batasi dalam safe integer range). Biaya pecahan NUMERIC(18,6), qty bahan NUMERIC(18,3); integer positif untuk jumlah botol. Decimal presisi tinggi diserialisasi sebagai string dalam kontrak jika perlu, jangan mengirim BIGINT sebagai tipe JS BigInt langsung. PK, FK, unique, check dan NOT NULL dibuat dalam migration. Semua entitas yang relevan memiliki created_at, updated_at, created_by. Nama kolom berikut rekomendasi schema fisik; DTO public tetap mengikuti frontend. Gunakan `selling_price` dan `is_active` di API meskipun nama SQL internal berbeda.

| Tabel | Kolom utama / tipe / aturan |
|---|---|
| profiles | id UUID PK FK auth.users; name text; role OWNER/CASHIER/FINANCE; active bool |
| products | id UUID; sku text unique nullable; name text; size_ml integer nullable; price BIGINT >0; description text; image_path text nullable; active bool; inventory_enabled bool |
| ingredients | id; name; type RAW/PACKAGING; base_unit g/ml/pcs; purchase_price; package_qty; package_unit; conversion_factor nullable; unit_cost NUMERIC; active; low_stock_threshold nullable |
| recipes | id; product_id FK; version int unique per product; status DRAFT/APPROVED/SUPERSEDED; yield_qty >0; approved_by; approved_at; notes |
| recipe_items | id; recipe_id FK; ingredient_id FK; qty_base >0; conversion_ref nullable; approved_unit_cost nullable; approved_line_cost nullable |
| product_cost_history | id; product_id FK; recipe_id nullable; unit_cost NUMERIC; effective_at; approved_by; status; reason; source_type |
| business_settings | singleton id; ktm_discount_per_unit; timezone; inventory_mode; costing_method; payment_methods; receipt_footer; brand settings |
| sales | id; invoice_no UNIQUE; cashier_id FK; business_date; occurred_at nullable legacy; subtotal; discount_total; total; payment_method; amount_received nullable; change nullable; status POSTED/VOID; ktm; legacy_ref nullable |
| sale_items | id; sale_id FK; product_id FK; product_name_snapshot; qty; unit_price; unit_cost nullable only when explicitly unavailable in legacy; cost_version_id; discount; line_total |
| sale_voids | id; sale_id UNIQUE FK; actor_id; reason; return_to_stock details; reversed_at; business_date; refund reference/account if applicable |
| idempotency_requests | id; operation; actor_id; key; request_hash; result_entity_id; response metadata; UNIQUE(operation,actor_id,key) |
| expenses | id; category_id FK; description; amount; date; account_id nullable P0; status DRAFT/POSTED/REVERSED; source_ref; notes |
| expense_categories | id; name; accounting_type OPERATING/INVENTORY/ASSET/OTHER; active |
| audit_events | id; actor_id; action; entity; entity_id; before_json; after_json; reason; timestamp; request_id |
| purchases | id; number UNIQUE; supplier; purchaser_id; date; total; receipt_status; payment_status; notes |
| purchase_items | id; purchase_id; ingredient_id; qty; unit; qty_base; unit_cost; line_total |
| purchase_payments | id; purchase_id; account_id; amount; date; reference; status |
| production_batches | id; product_id; recipe_id; batch_no UNIQUE; produced_at; target_qty; qty_good; qty_waste; total_cost; expires_at nullable P2; status DRAFT/POSTED |
| production_items | id; batch_id; ingredient_id; qty_used; cost_snapshot; conversion_ref |
| stock_movements | id; ingredient_id XOR product_id; batch_id nullable; qty_delta != 0; type; source_type; source_id; event_key UNIQUE; event_at; actor_id; reason |
| stock_balances | id; ingredient_id XOR product_id; qty_on_hand >=0; unique per item; optional cost basis where approved |
| members | id; name; active (not auth account) |
| capital_contributions | id; member_id; amount; contribution_date; allocation_period; account_id; status; notes |
| cash_accounts | id; name; type CASH/BANK/QRIS_PENDING; active; opening status |
| cash_movements | id; account_id; amount_signed !=0; business_date; source_type; source_id; event_key UNIQUE; status; reversal_of nullable FK |
| attachments | id; owner_entity; owner_id; storage_path unique; mime_type; size_bytes; created_by |
| import_batches | id; source_file; source_hash; status; created_by; approved_at |
| import_rows | id; batch_id; source_sheet; row_ref; source_hash; raw_json restricted; status; issue; imported_entity_id |

Relasi: product 1:N recipes/cost_history/sale_items; recipe 1:N items; sale 1:N items; sale 1:0..1 void; purchase 1:N items/payments; production 1:N inputs; member 1:N contributions; account 1:N cash movements. Ledger source ID polymorphic divalidasi service; gunakan FK konkret bila memungkinkan. FK histori RESTRICT, bukan CASCADE delete. Hanya satu cost version aktif per product (partial unique index). Approved recipe immutable; revisi membuat draft versi baru. Jangan menurunkan HPP lama dari master terkini.

Constraints: subtotal >=0, discount antara 0 dan subtotal, total = subtotal − discount; qty >0; pembayaran tunai >= total; noncash tidak memiliki kembalian. Sale_items line_total = qty*unit_price − discount. Cross-row total diperiksa service dalam transaksi. Ledger saldo harus sama dengan jumlah mutasi termasuk opening. Index FK, sales(business_date,status), sales(cashier_id,business_date), sale_items(product_id), expenses(date,status), inventory movement per item/event_at, cash account/date; index untuk filter pembelian/produksi. Invoice unik dibuat dengan sequence/counter yang aman terhadap concurrency (bukan MAX+1). Tidak perlu tabel laporan per bulan.

## 7. Core API requirements (P0)

### BE-01 — Product CRUD

GET list pagination/search/active; kasir hanya produk aktif. POST validates name, unique SKU optional, selling_price >0, size_ml optional positive, valid image reference; server menentukan id. PATCH whitelist fields; tidak dapat edit active_hpp atau saldo stok lewat product CRUD. DELETE hanya hard delete jika tidak direferensikan histori, selain itu deactivate dan return status eksplisit. Backend periksa constraint, race dan izin. Return list/detail shape konsisten: id, name, sku, selling_price, size_ml, image_url nullable, is_active, availability bila diizinkan; active_hpp hanya role sah, null jika belum approved. Jangan expose storage secret.

### BE-02 — Ingredients

CRUD bahan/kemasan, unit dasar, harga dan isi kemasan, conversion factor, threshold, status. Harga nonnegative, isi positif; zero-cost hanya jika sengaja divalidasi sebagai gratis, bukan fallback data hilang. Unit berbeda dimensi butuh konversi owner (g ke ml tidak otomatis 1:1). DELETE deactivate jika dipakai resep/ledger. Kalkulasi unit cost dengan decimal. Perubahan harga bahan memicu kebutuhan review HPP, tidak otomatis mengubah versi approved atau transaksi.

### BE-03 — Recipes dan HPP

Recipe draft per produk, yield valid, item quantity >0, satuan cocok, ingredient aktif, biaya lengkap. Kalkulasi: biaya satuan = harga beli / qty dalam satuan dasar; biaya seduhan = biaya total seduhan / yield valid; HPP per botol = (sum biaya bahan + biaya tambahan approved) / yield jika basis batch. Untuk resep per botol yield=1. Contoh sumber: madu 43.320/500 ml = 86,64/ml; susu 16.000/500 g = 32/g, tidak otomatis 32/ml. Jangan mereplikasi pembagi air 1.200 jika kemasan 1 liter tanpa klarifikasi. Valerian dengan biaya air kosong tidak dapat approved.

Calculate mengembalikan line cost, proposed_hpp, currency rounding, issues, can_approve; tanpa mengubah HPP aktif. Approve owner-only, hitung ulang dan lock produk/resep, verifikasi hasil review/version, snapshot biaya tiap bahan, supersede versi lama dan simpan versi aktif/audit atomik. Biaya per botol decimal dibulatkan sekali pada biaya standar rupiah yang disetujui. Harga jual tidak otomatis berubah. GET versions menyediakan histori sesuai kontrak. Simulasi diskon/komisi tidak membukukan transaksi. P0 memakai HPP standar approved; biaya aktual batch P1 memerlukan metode valuasi disepakati.

### BE-04 — Checkout POS

POST `/sales/checkout`, idempotency key wajib. Input produk/qty, ktm boolean, payment_method, expected_total, amount_received untuk CASH atau payment_confirmed untuk QRIS/TRANSFER. Tidak percaya harga/HPP/total client. Gunakan aturan KTM per botol sesuai settings dan eligibility yang disetujui; diskon tidak boleh membuat line negatif. P0 online-only. Jika HPP belum approved, usulan kebijakan live: blokir checkout produk dan return HPP_NOT_APPROVED sampai owner mengaktifkan biaya; fixture demo bisa memakai HPP approved demo. Stok nonaktif tidak berarti nol; aktif setelah opening balance disetujui.

Rumus subtotal = Σ(qty × harga); diskon = Σ(qty × diskon per unit eligible); total = subtotal − diskon; HPP penjualan = Σ(qty × snapshot biaya); laba kotor = total − HPP; kembalian = cash received − total. QRIS/TRANSFER adalah konfirmasi manual, bukan verifikasi gateway.

Transaction algorithm:
1. Verifikasi auth, role, schema, canonical request hash; normalisasi/merge duplikat product_id secara deterministik atau tolak sesuai OpenAPI. Qty integer positif dan limit item/qty yang wajar.
2. Mulai transaction; claim idempotency record UNIQUE. Jika key sama dan hash sama sudah commit, kembalikan hasil asli sesuai izin saat ini. Key sama payload berbeda => 409 IDEMPOTENCY_CONFLICT. Concurrent duplicate menunggu hasil pertama atau 409 REQUEST_IN_PROGRESS dengan retry aman.
3. Lock settings/produk dalam urutan ID stabil; baca harga dan cost version. Lock saldo stok jika aktif. Pastikan produk aktif, HPP valid, stok cukup, metode enabled, pembayaran valid.
4. Hitung ulang total. expected_total berbeda => 409 PRICE_CHANGED dengan quote yang sah, tidak ada side effects; client konfirmasi lalu gunakan key baru untuk payload baru hanya setelah request lama definitif gagal. Jangan retry unknown-state dengan key baru.
5. Generate UUID & invoice unik; insert sales dan semua sale_items snapshot nama/harga/HPP/diskon/cost version. Timestamp server.
6. Jika tracking aktif, insert mutasi SALE per item dan update saldo. Jika modul kas aktif, catat cash/pending tepat satu kali; uang diterima bukan nilai kas neto jika ada kembalian.
7. Insert audit dan selesaikan record idempotency dalam transaction yang sama. COMMIT, baru return 201. Bila error ROLLBACK semua. Jika koneksi putus setelah commit, replay menggunakan key yang sama mengembalikan transaksi lama (200).

Gunakan row locks atau isolation yang menjamin race stok/harga aman, retry serialization failure terbatas dengan transaction yang sama secara logis. Hindari I/O eksternal di dalam transaction. Deduplication result direkonstruksi dari snapshot, bukan cache field sensitif untuk role lain. Simpan key setidaknya sepanjang periode recovery yang disepakati; tidak menghapus key yang masih bisa dipakai untuk menggandakan penjualan.

### BE-05 — History, receipt dan void

GET sales supports q (invoice), from/to, status, payment_method, cashier filter owner/finance, page/limit; sort stabil newest first. Kasir own sales saja. Detail memuat receipt snapshot invoice_no, occurred_at, business_date, cashier name, item, subtotal, diskon, total, pembayaran, change, status. HPP/laba hanya owner/finance; nota pelanggan harus hanya subset non-sensitif. Legacy date-only tidak diberi jam palsu.

Void owner-only, reason required, posted→void satu kali. Lock sale dan related rows, buat reversal record, pengembalian kas sesuai refund yang dikonfirmasi dan akun/status payment; bila barang kembali layak jual tambahkan stok sesuai actual return, barang rusak tidak otomatis ditambahkan. Detail kebijakan refund/return harus disepakati owner. Jangan DELETE atau mengubah snapshot nilai. Audit dan ledger reversal atomik. Duplicate void replay aman; tidak menggandakan refund/stok.

### BE-06 — Expenses

Draft create/read/update/delete, posting memvalidasi kategori, amount integer >0, tanggal, akun jika kas aktif. Draft tidak memengaruhi laporan. Posted tidak dapat edit/delete, hanya reversal dengan alasan dan permission yang sesuai. Untuk P0 biaya operasional saja; pembelian persediaan/aset jangan otomatis dianggap beban. Reversal mencatat event berlawanan tanpa menghapus histori. Rincian endpoint draft→posted di bagian 12 sebagai tambahan kontrak yang perlu disinkronkan. Kategori dari API, bukan hardcode client.

### BE-07 — Dashboard dan sales report

Aggregate DB dari seluruh scope yang diizinkan, bukan hanya page list: count sales, qty, gross sales, discount, net sales, cost of goods, gross profit, payment breakdown, top products, series per tanggal. Owner/finance bisa melihat biaya sesuai permission; kasir tidak. Periode inklusif business date. Tidak ada data => total nol benar-benar hasil query; jika modul/data belum dikonfigurasi return null/status UNCONFIGURED, bukan angka nol palsu. Definisi void dan reversal harus konsisten lintas laporan (lihat bagian 10). Expense summary diberi label cakupan. Tidak menghitung ulang histori dari harga/HPP master.

## 8. Inventory, purchasing dan production (P1)

### BE-08 — Inventory

Ledger immutable: opening, purchase receipt, production input/output, sale, return, damage, adjustment. Saldo = opening + sum qty_delta. Saldo negatif dilarang. Lock stock balance terkait dan insert event unique/update balance dalam satu transaction. Adjustment owner-only memerlukan actual_qty, alasan, expected current balance atau version; server hitung selisih, 409 bila concurrent change. Tidak boleh langsung menulis balance tanpa ledger. Opening dilakukan lewat proses validasi owner; tracking_disabled / unconfigured tidak menolak POS karena stok 0 palsu. Kasir hanya menerima availability yang relevan. Stock opname dan threshold per barang. Expiry/lot dan FEFO P2.

### BE-09 — Purchases

Create/update DRAFT berisi supplier, date, items, qty/unit/harga, notes; server hitung total. Receipt dan payment independen. Receipt aktual menambah stok bahan serta cost basis sesuai kebijakan. Payment mencatat kas keluar, tidak mengurangi stok atau mencatat beban operasional kedua. P1 awal mendukung penerimaan penuh satu kali dan pembayaran penuh satu kali; partial receipt/payment opsional setelah kontrak disepakati. Status penerimaan terpisah dari status pembayaran (DRAFT/PENDING/RECEIVED/CANCELLED dan UNPAID/PAID/PARTIAL jika aktif). Lock purchase, validate outstanding dan status, idempotent event, audit. Harga atau kuantitas tidak boleh diubah setelah ada penerimaan/pembayaran tanpa reversal yang sah. Jika pembelian sudah dibayar tapi barang belum diterima, status tetap terpisah. Jangan gunakan expense form untuk pembayaran yang sama.

### BE-10 — Production

Draft menyimpan product_id, recipe version approved, target_qty, actual ingredients, qty_good, qty_waste, date, notes. Preview kebutuhan berdasarkan resep; posting menggunakan pemakaian aktual, bukan asumsi resep. Validate qty/units, cost snapshot, qty_good >=0 (biaya per botol hanya jika >0), qty_waste >=0, inventory tracking dan stok bahan cukup. Untuk batch gagal total, perlakuan waste cost perlu disetujui sebelum posting. Lock seluruh saldo ingredient/product dalam urutan stabil, insert production input negative dan output positive, simpan actual total cost, status POSTED, audit. Seluruh perubahan commit/rollback bersama. Sale berikut hanya mengurangi produk jadi, bukan bahan. P1 usulan moving weighted average untuk bahan, standar cost untuk laporan penjualan sampai actual costing disetujui; laporan biaya standar diberi label estimasi. Dilarang mengubah HPP aktif otomatis dari batch. Jangan mengarang expiry.

## 9. Capital, cash dan attachments (P1/P2)

### BE-11 — Members dan capital

Member adalah penyetor, bukan otomatis auth user. GET/POST members; simpan data minimum nama/status. Capital contribution: member_id aktif, amount >0, business date, allocation_period, account_id valid, notes/attachment. Posted contribution menambah kas dan modal, bukan omzet/laba. Idempotent transaction + audit. Pengembalian modal/reversal butuh kebijakan dan tambahan kontrak sebelum diaktifkan.

### BE-12 — Cash book

Cash accounts tunai, bank, QRIS pending opsional. Opening balance disetujui dan dicatat sebagai event opening, bukan sales. Saldo awal periode berasal dari ledger sebelum tanggal from; penerimaan dan pengeluaran dalam periode, saldo akhir = awal + masuk − keluar. Transfer antarakun dua event dengan source yang sama, tidak menaikkan kas total; endpoint transfer belum disepakati, jangan menambahkan flow live tanpa kontrak. QRIS belum cair dicatat pending hanya sesuai kebijakan; settlement P2 mereklasifikasi pending ke bank dan biaya admin tanpa membuat revenue lagi. Saldo kas dan laba berbeda. Laporan kas belum ready => null/status pending reconciliation. Jangan input kas ulang untuk aktivitas yang telah membukukan event.

### BE-13 — Attachment dan export

Private Storage; allowlist MIME JPEG/PNG/PDF sesuai kontrak, validasi signature, ukuran maksimal yang disepakati (usulan 5 MB), random storage path, tidak menerima path arbitrer dari client. Periksa permission ke entity pemilik sebelum upload/download signed URL. TTL pendek (usulan 5 menit). Jangan menyimpan URL signed sebagai path permanen. Untuk upload gagal DB insert, bersihkan object orphan dengan kompensasi; DB transaction tidak bisa meng-rollback Storage eksternal. Jangan expose bukti keuangan ke kasir. CSV export sesuai role/filter/report type, streaming atau batas export, sanitasi formula injection untuk text diawali =,+,-,@; header content-type/disposition. PDF dapat dibuat frontend dari data report.

## 10. Financial report definitions

| Report | Definisi |
|---|---|
| Sales | Penjualan bersih setelah diskon dan reversal, count/qty, breakdown payment, produk |
| P&L | Net sales − HPP penjualan = laba kotor; dikurangi beban operasional dan beban lain, ditambah pendapatan lain = laba bersih sederhana |
| Cash flow | Opening + money received − money paid = closing; internal transfer tidak mengubah total |
| Capital | Total setoran per anggota/periode; bukan revenue |
| Inventory | Saldo ledger, mutasi, ketersediaan, nilai hanya jika valuation disetujui |

Pembelian bahan tidak dihitung dua kali sebagai HPP dan beban operasional. Modal bukan laba; peralatan/aset dibedakan dari expense; penyusutan dan jurnal debit-kredit lengkap di luar scope. Usulan kebijakan reversal: laporan aktivitas berdasarkan business_date event (sale masuk di tanggal penjualan, reversal negatif di tanggal void), transaksi asli tetap tampil sebagai VOID pada history; count/qty net diberi label atau pisahkan posted_count dan void_count. Kebijakan ini perlu persetujuan owner/frontend agar filter tidak menyesatkan; jangan sekadar mengecualikan semua VOID dari periode lama tanpa mendefinisikan dampak retroaktif. HPP reversal mengikuti snapshot asli dan kebijakan retur/waste. Laporan kas mengikuti tanggal uang benar-benar diterima/dibayar. Semua report menyertakan `from`, `to`, `timezone`, scope/status data dan `costing_method` jika relevan.

## 11. Shared REST API contract — route inventory

Prefix `/api/v1`. `API_BASE_URL` frontend memuat prefix tersebut; Flutter menambahkan `/products`, bukan prefix dua kali. Seluruh route di bawah identik dengan mapping frontend bagian 20.2. Public hanya health. O=Owner, C=Cashier, F=Finance opsional. Hak baca kasir terfilter. Semua write yang memposting nilai/stok menggunakan idempotency key; draft create/update juga disarankan key jika client melakukan retry.

| Method & path | Frontend use |
|---|---|
| GET /health | Connectivity check, no sensitive data |
| GET /me | Profile and role |
| GET /dashboard | Dashboard filters |
| GET, POST /products | List and create |
| GET, PATCH, DELETE /products/:id | Detail, update, safe delete |
| GET, POST /ingredients | List and create |
| GET, PATCH, DELETE /ingredients/:id | Detail/update/deactivate |
| GET, POST /products/:id/recipes | List and create recipe draft |
| PATCH /recipes/:id | Update draft |
| POST /recipes/:id/calculate | Validated HPP preview |
| POST /recipes/:id/approve | Approve cost version |
| POST /sales/checkout | Atomic checkout with idempotency |
| GET /sales | Filtered history |
| GET /sales/:id | Detail and receipt |
| POST /sales/:id/void | Owner cancellation |
| GET, POST /purchases | List and draft |
| GET, PATCH /purchases/:id | Detail/update draft |
| POST /purchases/:id/receive | Receive goods |
| POST /purchases/:id/payments | Record payment |
| GET /inventory | Balances |
| GET /inventory/movements | Ledger |
| POST /inventory/adjustments | Adjustment |
| GET, POST /production | List/create draft |
| POST /production/:id/post | Post batch |
| GET, POST /expenses | List/create |
| GET, PATCH, DELETE /expenses/:id | Detail/edit/delete draft |
| POST /expenses/:id/reverse | Reverse posted expense |
| GET, POST /members | Members |
| GET, POST /capital | Capital contributions |
| GET /cash/accounts | Cash accounts |
| GET /cash/movements | Ledger |
| GET /reports/sales | Sales report |
| GET /reports/profit-loss | P&L |
| GET /reports/cash-flow | Cash flow |
| GET /reports/capital | Capital report |
| GET, PATCH /settings | Authorized configuration |
| POST /attachments | Upload |
| GET /attachments/:id/url | Temporary signed URL |
| GET /reports/export?format=csv | Export with report filters |

## 12. Contract conventions dan keputusan tambahan

Headers `Accept: application/json`, `Authorization: Bearer <access-token>`, `Content-Type: application/json` kecuali multipart. `Idempotency-Key: <uuid>` untuk checkout dan posting. GET list `page` default 1, `limit` default 20 max 100, `q`, `from`, `to`, `status`, filter spesifik seperti payment_method, product_id, account_id bila relevan. Date `YYYY-MM-DD` valid, inclusive business-date; timestamp ISO 8601 UTC. Query range time `[start,endExclusive)` bila memakai timestamp. Server memvalidasi from <= to dan batas query yang aman. Sort stable dengan tie-breaker id. Response list total hanya sesuai scope izin.

```json
{"data":{"id":"<uuid>","name":"Susu Camomile","selling_price":18000,"is_active":true}}
```
```json
{"data":[],"meta":{"page":1,"limit":20,"total":46}}
```
```json
{"error":{"code":"INSUFFICIENT_STOCK","message":"Stok tidak mencukupi","details":[]}}
```

200 read/update/replay; 201 create/first checkout; delete aman return 200 `{data:{id,action:"DELETED"|"DEACTIVATED"}}` (usulan, selaraskan dengan client). Error details berupa array `{field,code,message}` jika relevan, tidak ada stack trace/SQL. Request ID response header `X-Request-ID` (usulan). Export/file response menggunakan content type sesuai file, bukan JSON envelope.

### 12.1 Proposed gap resolutions (wajib update OpenAPI dan frontend bersama)

Bagian berikut menutup gap yang secara eksplisit dicatat PRD frontend. Ini tambahan desain backend, belum kontrak yang telah disetujui atau API aktif. AI agent BE membuat OpenAPI dan fixtures lebih dulu, FE agent menyesuaikan setelah kontrak disetujui; jangan implementasikan endpoint berbeda secara sepihak.

| Gap | Resolusi usulan | Priority |
|---|---|---|
| Diskon kasir | GET /settings return safe projection untuk C (ktm_discount_per_unit, enabled methods, inventory_mode) | P0 |
| Draft expense posting | POST /expenses/:id/post, reason/confirmation jika perlu; POST /expenses default DRAFT | P0 |
| Expense categories | GET /expense-categories (read sesuai izin); seed kategori non-sensitif | P0 |
| HPP history | GET /products/:id/recipes mencakup versi dan approved cost; GET /products/:id/cost-history jika perlu histori legacy terpisah | P0/P1 |
| Production detail/edit | GET, PATCH /production/:id (PATCH draft only) | P1 |
| Purchase receipt/payment DTO | receive full receipt, payments full outstanding, partial deferred | P1 |
| Checkout unknown status | Replay POST /sales/checkout dengan key sama; optional GET /sales/checkout-status?key=... scoped actor, route dideklarasi sebelum /sales/:id | P0/P2 |
| User admin | optional GET/POST /users, PATCH /users/:id; server admin Auth dan profile lifecycle, tanpa registrasi publik | P2 |
| Export type | GET /reports/export?format=csv&report=sales&from=...&to=... | P1 |
| Attachment | multipart fields file, owner_entity, owner_id; upload setelah entitas draft dibuat | P1 |

Jangan mengklaim gap resolved sebelum kontrak `docs/openapi.yaml` divalidasi kedua agent. Versi response public stabil; breaking change memerlukan koordinasi/versi baru. Backend owns OpenAPI, frontend pins contract commit/version. Sertakan contoh request/response dan auth untuk setiap endpoint, schema nullable, enum, HTTP error dan pagination; contract tests memastikan implementasi sesuai. 

## 13. DTO specifications — auth, master, recipes

Berikut schema usulan rinci untuk menghindari interpretasi berbeda. `id`/reference UUID, money integer kecuali decimal cost/quantity eksplisit. Jangan mengeksekusi placeholder literal. Field response tambahan yang belum ada di FE harus disepakati via OpenAPI. Semua request menolak field yang tidak diizinkan; derived fields read-only.

| Route | Request fields | Response data |
|---|---|---|
| GET /me | bearer | id, name, email (own), role, permissions[], active |
| GET /products | q, page, limit, is_active | list id,name,sku,selling_price,size_ml,image_url,is_active, availability, active_hpp authorized nullable |
| POST /products | name, sku?, selling_price, size_ml?, description?, image reference?, is_active? | product DTO |
| PATCH /products/:id | subset mutable fields | product DTO |
| DELETE /products/:id | none | id, action |
| POST /ingredients | name,type,base_unit,purchase_price,package_qty,package_unit,conversion_factor?,low_stock_threshold?,is_active? | ingredient DTO including unit_cost decimal string, validation state |
| PATCH /ingredients/:id | mutable subset | ingredient DTO |
| POST /products/:id/recipes | yield_qty, items[{ingredient_id,qty,unit}], notes? | recipe id, version, status, items |
| PATCH /recipes/:id | draft fields only | recipe DTO |
| POST /recipes/:id/calculate | draft version/revision if needed | proposed_hpp, lines, issues[], can_approve, calculation revision |
| POST /recipes/:id/approve | expected revision/proposed_hpp, reason | approved recipe, cost version, active_hpp |

`?` = optional. Require product name, qty, price, and units as defined earlier. Optional field null vs omitted explicitly declared in OpenAPI. `active_hpp` omitted entirely for CASHIER. Draft calculation result revision must reflect input cost and recipe version, so approval fails 409 if ingredients changed since review.

## 14. DTO specifications — checkout and receipt

```http
POST /api/v1/sales/checkout
Authorization: Bearer <access-token>
Idempotency-Key: <uuid>
Content-Type: application/json
```
```json
{
  "items": [{"product_id": "<uuid>", "qty": 2}],
  "ktm": true,
  "payment_method": "CASH",
  "amount_received": 50000,
  "expected_total": 32000
}
```

QRIS/TRANSFER must supply `payment_confirmed: true`; omit cash fields. Enum `CASH`, `QRIS`, `TRANSFER`; `status` POSTED/VOID. Response example synthetic, cashier-safe:

```json
{
  "data": {
    "id": "<sale-uuid>",
    "invoice_no": "TT-20261208-0001",
    "business_date": "2026-12-08",
    "occurred_at": "2026-12-08T10:00:00Z",
    "cashier": {"id":"<user-uuid>","name":"Kasir Demo"},
    "status": "POSTED",
    "items": [{"product_id":"<uuid>","product_name":"Susu Camomile","qty":2,"unit_price":18000,"discount":4000,"line_total":32000}],
    "subtotal":36000,
    "discount_total":4000,
    "total":32000,
    "payment_method":"CASH",
    "amount_received":50000,
    "change":18000
  }
}
```

Owner/Finance authorized sales-detail projection may include total_hpp, gross_profit, per-item unit_cost and cost version; do not include in customer receipt. For 2 Camomile fixture HPP 8092, HPP total 16184, gross profit 15816. Replay returns original snapshot (200), not recalculated. Price conflict example:

```json
{"error":{"code":"PRICE_CHANGED","message":"Harga atau diskon berubah. Konfirmasi ulang.","details":[{"field":"expected_total","code":"TOTAL_CHANGED","message":"Total baru tersedia","current_total":34000}]}}
```

Void request proposal: `{reason, return_items:[{sale_item_id,qty_good_returned}], refund_confirmed, refund_account_id?}`; backend computes refund and validates quantities, status and actual payment policy. For simple MVP whole-transaction void only; partial refund not included. If inventory disabled return_items omitted. Refund settlement semantics must be validated before live use.

## 15. DTO specifications — inventory, purchases, production

| Route | Body / query proposal | Response data |
|---|---|---|
| GET /inventory | type, q, page, limit, low_stock | id,item_type,name,qty_on_hand nullable,unit,tracking_status,availability,low_stock |
| GET /inventory/movements | item_type,item_id,from,to,type,page,limit | id,qty_delta,type,source_type,source_id,event_at,reason,actor, balance if available |
| POST /inventory/adjustments | item_type,item_id,actual_qty,expected_qty,reason | movement, balance |
| POST /purchases | supplier,date,items[{ingredient_id,qty,unit,unit_price}],notes? | id,number,items,total,receipt_status,payment_status |
| PATCH /purchases/:id | draft subset only | updated purchase |
| POST /purchases/:id/receive | items[{purchase_item_id,received_qty}],date,notes? | purchase, resulting status |
| POST /purchases/:id/payments | account_id,amount,date,reference? | payment and purchase status |
| POST /production | product_id,recipe_id,target_qty,items[{ingredient_id,qty_used,unit}],qty_good,qty_waste,produced_at,notes? | draft batch, expected/actual quantities and estimate |
| POST /production/:id/post | expected_revision,confirmation | posted batch and resulting balances |

Quantity decimal strings for measured ingredients, integer for bottles. Purchase `unit_price` refers to selected purchase unit; server converts to base unit with valid conversion. Receive/pay MVP full only; return 422 for partial unsupported, not silently treat as paid/received. Draft may be incomplete but posting cannot. Production detail/PATCH are additional routes in section 12. Reject inappropriate status transitions.

## 16. DTO specifications — finance and reporting

| Route | Body / query proposal | Response data |
|---|---|---|
| POST /expenses | category_id,description,amount,date,account_id?,notes? | draft expense id,status,amount |
| PATCH /expenses/:id | mutable draft subset | expense |
| POST /expenses/:id/post (proposed) | confirmation | POSTED expense |
| POST /expenses/:id/reverse | reason,date,confirmation | REVERSED expense + reversal reference |
| POST /members | name | member id,name,active |
| POST /capital | member_id,amount,contribution_date,allocation_period,account_id,notes? | contribution id,status,amount |
| GET /cash/accounts | active | account id,name,type,configuration status |
| GET /cash/movements | account_id,from,to,source_type,page,limit | data list + meta and period balance summary per contract |
| GET /dashboard | from,to | dashboard summary + trends, products, payments, alerts by role |
| GET /reports/sales | from,to,payment_method? | summary,series[],payment_breakdown[],products[] |
| GET /reports/profit-loss | from,to | net_sales,cost_of_goods,gross_profit,operating_expenses,other_income,other_expenses,net_profit,scope,costing_method |
| GET /reports/cash-flow | from,to,account_id? | opening_balance,inflow,outflow,closing_balance,breakdown,configuration_status |
| GET /reports/capital | from,to,member_id? | total_contributions,by_member[],scope |
| GET /settings | none | role-safe business settings |
| PATCH /settings | whitelist mutable settings | settings + revision |

Example sales report fixture shape (numbers synthetic sample 2 Camomile sale):

```json
{"data":{"from":"2026-12-08","to":"2026-12-08","timezone":"Asia/Jakarta","summary":{"transaction_count":1,"quantity_sold":2,"subtotal":36000,"discount_total":4000,"net_sales":32000,"total_hpp":16184,"gross_profit":15816},"series":[{"date":"2026-12-08","net_sales":32000}],"payment_breakdown":[{"payment_method":"CASH","amount":32000}],"products":[{"product_id":"<uuid>","name":"Susu Camomile","qty":2,"net_sales":32000}],"costing_method":"STANDARD","scope":"SALES_LEDGER"}}
```

Only owner/finance receives HPP/laba fields. `null` with configuration status for unavailable amounts; frontend can distinguish zero activity. Export uses identical scope/filter and definitions. Expense/category, ledger and production extra DTO fields must be frozen in OpenAPI before integration.

## 17. Error handling and validation catalog

| HTTP | Codes / reason | Server behavior |
|---|---|---|
| 400 | INVALID_REQUEST, INVALID_JSON, INVALID_DATE | malformed schema/query, no writes |
| 401 | UNAUTHENTICATED, TOKEN_EXPIRED | token invalid, do not expose auth internals |
| 403 | FORBIDDEN, ACCOUNT_INACTIVE | no permission |
| 404 | NOT_FOUND | missing/not visible resource as policy |
| 409 | PRICE_CHANGED, INSUFFICIENT_STOCK, IDEMPOTENCY_CONFLICT, REQUEST_IN_PROGRESS, VERSION_CONFLICT, DUPLICATE_SKU, INVALID_STATUS | conflict; safe details and retry rules |
| 422 | INSUFFICIENT_PAYMENT, PAYMENT_NOT_CONFIRMED, HPP_NOT_APPROVED, INVALID_CONVERSION, INCOMPLETE_COST, INVENTORY_NOT_CONFIGURED, UNSUPPORTED_PARTIAL_PAYMENT | invalid business operation |
| 429 | RATE_LIMITED | Retry-After when applicable |
| 500 | INTERNAL_ERROR | generic message, log request id |
| 503 | SERVICE_UNAVAILABLE | dependencies unavailable, no false success |

Central error middleware maps known PostgreSQL constraint failures to controlled 409/422. Unknown errors never leak stack/query. Validate all route params, JSON bodies, query, multipart; disallow mass assignment, unexpected fields, negative prices, nonfinite values, overflows, excessive precision and invalid enums. Parameterized SQL always, sort/filter columns allowlisted. Return only serialized data (no raw DB errors). 

## 18. Audit, idempotency and consistency requirements

Write audit for login-related admin events where available, create/update/deactivate products, changes HPP and settings, checkout, void, expense posting/reversal, stock, purchase, production, capital and migration. Actor/time/request_id/source entity; avoid copying secret, token, raw PII unnecessarily. Audit access owner/restricted; append only, retention owner policy. Audit records related to DB mutations are committed atomically with them. Financial posted entities immutable except explicit state transitions and reversal records. Idempotency required for all money/stock postings; duplicate key different payload fails; business unique event key prevents replay even across retries. Reconcile ledger and balance through read-only consistency job/script; corrections require approved adjustment, not silent rewrite. Do not run background jobs silently changing costs or balances.

## 19. Migration plan — spreadsheet to database

1. Archive original two workbooks privately read-only, fingerprint; define cutoff and owner approval. Dry-run importer never changes production.
2. Parse master products, transaction rows with ID, expenses, HPP recipes and journals. Keep source_file/sheet/row and import batch. Detect cached formula missing, invalid date, duplicate keys, missing time, currency mismatch; stage issues.
3. Unpivot Qty Original/Camomile/Valerian into sale_items. New UUID/invoice; legacy ID + date + source row hash. Preserve recorded total/HPP; if per-item snapshot not reconstructible, flag, do not fabricate allocations. Keep original row values in restricted staging.
4. Import HPP master as legacy cost references, recipe as DRAFT; never auto-approve inconsistent conversion. Keep current data separate from demo fixture.
5. Reconcile November kasir Rp809.000 vs financial recap (prior PRD identifies discrepancy), avoid counting journal and sale as duplicate revenue. Expenses likewise dedup. Classify modal, inventory purchase, operating expense, assets/other cash receipts separately; approval needed.
6. Inventory/Pembelian workbook templates incomplete; no assumed zero opening. Owner supplies physical counts, cash opening and payment status. Import history without generating new live stock/cash movements twice; choose explicit cutoff/opening policy.
7. Generate reconciliation CSV and exception list, compare approved expected values, approval/sign-off before production import. Transactional batches and unique import fingerprint/row identity prevent reimport duplication. Backup before migration, test rollback/restore. After cutoff application becomes primary.

Baseline for approved historical sales verification from master PRD:

| Date | Transactions | Bottles | Net sales | HPP |
|---|---:|---:|---:|---:|
| 19 Nov 2026 | 11 | 19 | 323000 | 149233 |
| 20 Nov 2026 | 5 | 9 | 157000 | 71925 |
| 21 Nov 2026 | 5 | 6 | 103000 | 47649 |
| 22 Nov 2026 | 7 | 9 | 162000 | 72828 |
| 23 Nov 2026 | 4 | 4 | 64000 | 30562 |
| 5 Dec 2026 | 14 | 22 | 387000 | 175315 |
| Total | 46 | 69 | 1196000 | 547512 |

Do not treat baseline as whole-business profit. 5 Dec recorded cashier gross profit Rp211.685 less expense Rp250.000 = −Rp38.315 in that scope. No new audit of workbook made for this document.

## 20. Non-functional and security requirements

| Requirement | Acceptance target (proposed) |
|---|---|
| Performance | p95 reads <2 s, checkout <3 s on agreed network/test environment with 10k sales; measure |
| Reliability | No partial posts, no negative tracked stock, no duplicate checkout under concurrency |
| Security | Verified auth and object-level permissions on every business route, least privilege, TLS |
| Privacy | Cashier DTO excludes HPP/laba, private storage, no secrets or actual financial workbook in repo |
| Maintainability | Lint, modular services, SQL migrations, contract tests and README |
| Observability | Request ID, duration/status/error code, redacted logs, health/readiness |
| Backup | Scheduled backup per hosting capability, test restore before go-live; owner approves retention |
| Localization | IDR integer, decimal cost, Asia/Jakarta dates, user-facing Bahasa Indonesia |
| Availability | Online-first, no fake offline sale, recover retry with same idempotency key |

Apply secure headers, rate limits especially write/admin/upload, SQL injection prevention, file validation, no verbose production errors. No hardcoded token, password or fallback admin. CI runs secret checks, lint, tests; dependency updates reviewed, avoid broad permissions. Logs do not store full body/token/receipt proofs. Auth and data access are not delegated to frontend route guards.

## 21. Testing plan — acceptance and integration

Unit: discount, price totals, cash change, decimal rounding, conversion, HPP, schema validation, role projection, dates, status machine. Integration: Express with isolated PostgreSQL and synthetic users/verified auth fixture; real transaction concurrency using separate clients; storage test double plus staging upload test; no production write. Contract: validate request/response against OpenAPI, run sample fixtures with Flutter repository. E2E: actual staging backend with FE checkout and CRUD. All tests below are planned, not executed results.

| ID | Scenario | Expected |
|---|---|---|
| BE-T01 | health ready | 200 minimal data |
| BE-T02 | invalid/expired token | 401 |
| BE-T03 | inactive account | 403 |
| BE-T04 | cashier reads another sale | denied |
| BE-T05 | cashier requests cost fields/report/export | no leak / 403 |
| BE-T06 | create product valid | 201 persisted |
| BE-T07 | duplicate SKU | 409 |
| BE-T08 | negative price/mass assignment | rejected |
| BE-T09 | update/delete unused product | success |
| BE-T10 | delete referenced product | deactivate or reject according contract, history retained |
| BE-T11 | ingredient cost 43320/500 ml | 86.64/ml |
| BE-T12 | unsupported g→ml | approval blocked |
| BE-T13 | missing water cost | approval blocked |
| BE-T14 | approve new cost | one active version |
| BE-T15 | concurrent HPP approval | no two active versions; conflict if stale |
| BE-T16 | Original + Camomile | 33000 |
| BE-T17 | same with KTM | 29000 |
| BE-T18 | 2 Camomile KTM cash 50000 | total 32000, change 18000, HPP 16184, gross profit 15816 (demo) |
| BE-T19 | no items or nonpositive qty | reject, no writes |
| BE-T20 | cash insufficient | reject, no writes |
| BE-T21 | QRIS not confirmed | reject |
| BE-T22 | price changed after cart | 409, no sale |
| BE-T23 | HPP not approved (live policy) | reject with clear code |
| BE-T24 | same checkout key/payload replay | same sale, one set of ledger rows |
| BE-T25 | same key different payload | 409 |
| BE-T26 | simulate response lost after commit | retry recovers existing sale |
| BE-T27 | two cashiers buy last tracked bottle | exactly one succeeds |
| BE-T28 | inject failure before commit | sales/items/stock/cash/audit all rollback |
| BE-T29 | price/HPP update after sale | snapshot unchanged |
| BE-T30 | void repeated | no duplicate refund or stock |
| BE-T31 | expense draft CRUD | no cash or posted expense until post |
| BE-T32 | expense reverse | immutable original, one reversal |
| BE-T33 | purchase draft | no stock/cash movement |
| BE-T34 | received unpaid purchase | stock increases, cash unchanged |
| BE-T35 | paid purchase | cash decreases once; not duplicate expense |
| BE-T36 | insufficient material production | rollback all |
| BE-T37 | production posted | materials decrease and good bottles increase atomically |
| BE-T38 | sale of produced bottle | only finished stock decreases |
| BE-T39 | stock adjustment stale version | 409 |
| BE-T40 | capital deposit | cash increases, net sales unchanged |
| BE-T41 | date boundary Jakarta | records included in correct business date |
| BE-T42 | legacy 20 Nov / 5 Dec report | 5/14 sales, 9/22 bottles, 157000/387000 |
| BE-T43 | import repeat | no duplicate records |
| BE-T44 | unauthorized signed URL / oversized file | blocked |
| BE-T45 | report CSV vs JSON totals | same filter and permission |
| BE-T46 | unconfigured opening stock/cash | unavailable status, not fake zero |
| BE-T47 | SQL injection query / invalid sort | safe rejection or parameterized query |
| BE-T48 | owner approved void policy across dates | consistent sales/HPP/cash event reporting |
| BE-T49 | failed DB dependency | 503, no success claim |
| BE-T50 | restore backup in isolated environment | reconciled ledger and counts |

Record actual outcomes, timestamps, environment and defects. Do not mark pass before execution. P0 release requires P0 scenarios pass; P1/P2 scenarios become release gates when enabled.

## 22. Implementation roadmap and dependency order

| Phase | Deliverables | Exit criteria |
|---|---|---|
| 1 Foundation | app/server, env, db migrations, auth middleware, profile/roles, health, OpenAPI initial | health/auth/test DB working |
| 2 Core master | products/ingredients CRUD, settings safe read, synthetic seeds, recipe draft/approval | validated DTO and CRUD tests |
| 3 POS | atomic checkout, idempotency, snapshots, history, void | concurrency/rollback/role tests |
| 4 Reporting | expenses draft/post/reverse, dashboard, sales reports | baseline fixtures, FE contract passed |
| 5 P1 Integration | opening, purchases, inventory, production, capital, cash, P&L, attachments | ledger invariants and owner approval |
| 6 Release | migration dry run/approval, backups, HTTPS staging/production, UAT, docs | release gate sign-off |
| 7 P2 | QRIS settlement, lot/expiry, commission, advanced exports/admin | separately approved rules and tests |

For UAS prioritize phases 1–4 with actual backend integration; do not claim full replacement of spreadsheets until P1 and migration approved. Develop each slice with migration, service, route, OpenAPI schema and tests. FE can use labeled mock data in dev only; coordinate fixtures as soon as OpenAPI freezes. No mock success in production.

## 23. GitHub, deployment and deliverables

Repo `tea-time-pos-api`, separate Git history from mobile. Branch main + feature/*, optional develop. Commit real progress, conventional messages. Suggested scripts (agent must implement and document actual commands): `npm ci`, `npm run dev`, `npm run migrate`, `npm run seed:demo`, `npm run lint`, `npm test`, `npm start`. Provide `.env.example` without secrets. CI verify lint/test, isolated DB migration, contract schema. Hosting platform not selected; choose HTTPS host supporting Node/connection limits, do not assume free tier. Separate dev/staging/prod credentials; use controlled migration release step, not destructive schema auto-reset at startup. Configure monitoring and backup. README documents API_BASE_URL for Flutter, auth configuration, test user setup without passwords committed, migration/seed/test, environment, limitations, sample curl, OpenAPI version, deployment and rollback procedure.

Required output: Node source, migration SQL, synthetic seed, import scripts with dry run, `docs/openapi.yaml`, PRD, README, DATABASE.md, MIGRATION.md, TESTING.md, tests, staging endpoint, evidence of actual execution. No Flutter source, APK or UI screenshots in backend scope except integration reference links. No raw financial workbook or live secret in repo.

## 24. Decisions requiring owner and FE/BE alignment

| Decision | Status / gate |
|---|---|
| Original/Valerian HPP and active product cost | Owner must approve before live sale costing |
| Gram/ml and brewing yield, incomplete water cost | Validate before recipe approval |
| KTM eligibility and value | Confirm before live checkout; 2000 per bottle baseline only |
| Commission | Simulation until real policy approved |
| Stock opening, inventory enablement | Owner opname/cutoff before P1 |
| Standard vs actual costing, waste and returns | Approve policy before financial costing |
| Void/refund timing and report reversal convention | Confirm owner + FE contract before live void |
| Purchase partial payments/receipts | Full-only MVP proposal, validate |
| Opening balances and QRIS settlement | Reconcile before cash go-live |
| Expense categories/posting, production detail, settings DTO | Freeze shared OpenAPI before integration (section 12) |
| Role Finance, admin account lifecycle | Owner decision; optional |
| API host, Supabase project, secrets, backup, retention | Not yet provided |
| Actual deployment and tests | Not performed as part of PRD |

Implementation choices such as Zod, JS ESM, SQL field naming, decimal encoding, draft posting, full-only receiving, upload limit and expiry, extra endpoints and reversal date convention are proposed refinements; they do not override owner policy or existing FE contract without coordination. Baseline data follows master/frontend PRD, not independent workbook re-verification. Document contract changes in both repositories and maintain one versioned OpenAPI source in backend.

## 25. AI agent execution rules and Definition of Done

- Work exclusively in `tea-time-pos-api`, no Flutter implementation. Follow this PRD and companion FE API mapping; resolve contradictions explicitly in OpenAPI before coding integration.
- Never hardcode products/prices/stock/financial data in controllers. Seeds demo are separate and labeled. Never create production demo admin passwords or commit secrets.
- Backend is authority for permission, money, time, HPP, inventory and ledger. Use validated DTO, parameterized SQL and one transaction client; do not trust client calculations.
- Build in order P0→P1→P2. For every endpoint implement migration/validation, service, auth, serializer, tests, docs; don't leave successful mock handlers or TODO logic on released routes.
- Do not silently activate HPP or stock, invent missing data, recalculate historical amounts or import production data without owner approval.
- Ensure retry safety and rollback; confirm actual tests before reporting completed. Document limitations and missing contracts.

Definition of Done per release: API starts from clean setup; migrations run; auth and role isolation pass; CRUD persisted; checkout/void and financial writes idempotent and atomic; snapshots retained; reporting and ledger reconcile; OpenAPI matches implementation and FE consumes same contract; tests/lint pass; secret scan clean; README/run/migrate instructions reproducible; health and HTTPS staging available; owner UAT and migration approval recorded where needed. P0 is core POS, P0+P1 with approved opening data is integrated replacement, not before.

**Final scope:** Node.js + Express.js backend, Supabase PostgreSQL, Supabase Auth verification, private storage and `/api/v1` REST API in independent repository `tea-time-pos-api`. Save as `docs/PRD.md` in backend repository. The mobile repository consumes the shared contract only.
