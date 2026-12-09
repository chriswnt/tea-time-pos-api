# Tea Time POS API

Backend REST API untuk Tea Time POS: Express.js + PostgreSQL (Supabase), verifikasi Supabase Auth, dan `/api/v1` sebagai sumber kebenaran transaksi, HPP, stok, kas, dan laporan.

## Status implementasi

Fondasi aplikasi (Express app factory, konfigurasi environment tervalidasi, structured logging, request ID, rate limit, health check) tersedia pada fase ini. Modul bisnis ditambahkan bertahap sesuai `docs/PRD.md` dan dilacak di README pada commit berikutnya.

## Menjalankan

```bash
npm ci
cp .env.example .env
npm run migrate
npm run seed:demo
npm run dev
```

- `npm start` — menjalankan server tanpa watch.
- `npm run migrate` — menerapkan migration SQL berurutan.
- `npm run seed:demo` — seed data demo sintetis (bukan data produksi).
- `npm run lint` — ESLint.
- `npm test` — unit dan integration test.

## Endpoint

Base URL untuk Flutter adalah `https://<host>/api/v1` (variabel `API_BASE_URL` sudah memuat prefix). Endpoint publik hanya `GET /api/v1/health`.

```bash
curl -s http://localhost:3000/api/v1/health
```

## Konfigurasi

Semua variabel tercantum di `.env.example`. Rahasia tidak boleh di-commit. Backend memverifikasi access token Supabase (JWKS asimetris; legacy HS256 hanya bila `SUPABASE_JWT_SECRET` diisi), tidak membuat password sendiri.

## Dokumentasi

- `docs/PRD.md` — product requirements backend.
- `docs/openapi.yaml` — kontrak API (ditambahkan saat modul bisnis stabil).
- `docs/DATABASE.md`, `docs/MIGRATION.md`, `docs/TESTING.md` — ditambahkan bersama migration.

## Lisensi

Internal project, tidak dipublikasikan.
