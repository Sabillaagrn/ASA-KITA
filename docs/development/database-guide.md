# Panduan Database

PostgreSQL 16. Akses dari kode memakai Kysely 0.28 dengan tipe hasil `kysely-codegen` (`src/database/db.types.ts`).

## Migrasi
- Berkas SQL eksplisit di `database/migrations/NNNN_nama.sql`. Setiap berkas berjalan dalam satu transaksi. Checksum dicatat di `schema_migrations`.
- `npm run migration:latest`: terapkan migrasi yang belum dijalankan. `npm run migration:status`: tampilkan status.
- `npm run migration:reset`: **menghapus skema** lalu menerapkan ulang. Hanya untuk development/test.
- Production (image Docker): `npm run migration:prod`, atau `docker compose --profile app run --rm migrate`.
- Mengubah skema:
  1. Buat `000N_*.sql` baru. Jangan ubah `0001` atau `0002`.
  2. Jalankan `npm run migration:latest`.
  3. Jalankan `npm run db:types`.
  4. Jalankan `npm run typecheck`.

| Migrasi | Isi |
|---|---|
| 0001 | Skema lengkap Task 04: tabel, enum, indeks unik parsial (alokasi ganda), trigger I-3 `shipments_fee_guard`, audit append-only |
| 0002 | Data referensi: kategori organisasi, kode checklist, alasan penolakan, konfigurasi skor awal |

## Konvensi
- Kolom `NUMERIC` dan `INT8` dibaca sebagai **string**. Hitung dengan `decimal.js`.
- Kolom `DATE` dibaca sebagai string `YYYY-MM-DD` (KI-09) agar tidak bergeser zona waktu.
- Transaksi memakai `database.transaction(tx => …)`. Urutan kunci baris yang baku: organizations → cp_memberships → donor_profiles → donations → aid_requests → matches → shipments → shipping_quotes. Urutan ini mencegah deadlock.
- Setiap transisi status dicatat lewat `TransitionsService.record` (status_transitions + audit). Notifikasi dibuat lewat `OutboxService.emit` di transaksi yang sama.
- `audit_log` bersifat append-only dan berantai hash. Trigger menolak UPDATE, DELETE, dan TRUNCATE. Catatan bebas disimpan di `change_history` agar bisa diredaksi.
- PII (No. WA, alamat, identitas Donatur) dienkripsi AES-256-GCM per kolom. Pencarian No. WA memakai blind index HMAC.

## Skema pg-boss
Worker membuat skema `pgboss` sendiri saat start. Skema ini tidak dikelola migrasi aplikasi.

## Seed
`SEED_PASSWORD=… npm run seed` mengisi data **DUMMY**:
- kecamatan `DEV-*`;
- katalog dan kurir;
- kata terlarang;
- dua Admin dummy via bootstrap;
- akun contoh.

Seed menolak berjalan bila `NODE_ENV=production`. Data seed tidak boleh dipakai di lingkungan lain.
