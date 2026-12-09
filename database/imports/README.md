# Import Staging

Folder ini disediakan untuk alur migrasi spreadsheet. Live import belum diaktifkan.

## Dry run

```bash
node scripts/import-dry-run.js --file path/to/sales.csv
```

Format minimum CSV: `date,invoice_no,sku,qty,unit_price` dengan kolom opsional `discount`.
Kolom tanggal memakai `YYYY-MM-DD`. Script hanya membaca dan meringkas:

- jumlah baris, invoice, botol;
- gross, diskon, net;
- total per SKU;
- issue struktural per baris.

Script tidak membuka koneksi database dan tidak menulis apa pun.

## Aturan sebelum live import

1. Arsipkan workbook asli secara privat dan catat hash-nya.
2. Jalankan dry run pada salinan, bukan file asli.
3. Cocokkan baseline yang disetujui (mis. 20 Nov dan 5 Des 2026) sebelum cut-off.
4. Owner menyetujui opening stock, saldo kas awal, HPP, dan status pembayaran.
5. Import live harus memakai batch/row hash, staging terbatas, dan approval owner.
6. Jangan commit workbook keuangan asli atau secret apa pun.
