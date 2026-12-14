# Keputusan Teknis Implementasi (Task 05)

Dokumen ini mencatat keputusan yang diambil **saat implementasi** dan deviasinya dari rancangan Task 04. Keputusan rancangan TD-01..TD-30 tetap berlaku (lihat `docs/source/task-04-register-keputusan-teknis.md`). Keputusan yang butuh PM (PD-01..PD-11) **belum** diputuskan PM; implementasi memakai rekomendasi Task 04 sebagai default yang dapat diubah.

Status: draf, ditulis 2026-12-15.

## KI-01 — Versi pustaka diturunkan dari rilis terbaru

| Pustaka | Terbaru saat implementasi | Dipakai | Alasan |
|---|---|---|---|
| NestJS | 12 | **11** (CommonJS) | NestJS 12 ESM-only; bentrok dengan Jest 29 + ts-jest (CJS) |
| Kysely | 0.29 | **0.28.20** | 0.29 ESM-only |
| pg-boss | 12 | **10.4.2** | 11+ ESM-only |
| uuid | 14 | **11** | 12+ ESM-only |

- **Konsekuensi:** keamanan masih didukung (versi LTS/minor terbaru di jalurnya); migrasi ke ESM menjadi pekerjaan terpisah (ubah `module`, Jest → ESM/Vitest).
- **Peninjauan ulang:** sebelum produksi, atau bila salah satu jalur versi berhenti menerima patch keamanan.

## KI-02 — Format respons seragam (envelope)

- **Sukses:** `{ "success": true, "data": …, "meta": { "requestId": "…", "pagination": { "nextCursor", "limit" }? } }`
- **Error:** `{ "success": false, "error": { "code", "message", "details" }, "meta": { "requestId" } }`

Deviasi dari Task 04 §1.1, yang hanya mendefinisikan `{ error: {…, requestId} }` dan untuk paginasi `{ items, nextCursor }`:
- `requestId` dipindah ke `meta`.
- Ditambah flag `success`.
- Daftar berhalaman memakai `data` (array) + `meta.pagination`.

Alasannya: satu bentuk untuk semua respons memudahkan klien FE dan mock server. Metadata tambahan daftar ada di `meta` (mis. `meta.unreadCount` pada `/notifications`). Kode error stabil dan tercantum di `docs/api/api-error-catalog.md`.

## KI-03 — Login (RD-15) berbeda dari Figma; autentikasi produksi BELUM siap

- **Login.** Login hanya **No. WhatsApp + kata sandi** sesuai RD-15 / FR-003, ditolak bila memakai email. Frame Figma F 2B masih menampilkan login email. Itu **perbedaan yang disengaja** (SKPL §11.1: "login dengan email (F 2B) dihapus"). Figma tidak diubah; desainer/PM perlu menyesuaikan frame.
- **OTP.** OTP dikirim lewat adapter `MockMessageSender`. Tidak ada pesan WhatsApp nyata, karena penyedia belum dipilih (PD-04 / RD-12).
- **Penjagaan produksi.** Validasi env **menolak** `NODE_ENV=production` bila:
  - `WHATSAPP_PROVIDER=mock`;
  - `STORAGE_DRIVER=local`;
  - `COOKIE_SECURE=false`.
- **Kesimpulan:** registrasi, login, reset sandi, dan step-up Admin **berfungsi penuh di development/test, tetapi belum dapat dipakai di produksi** sampai adapter WhatsApp nyata dibuat.
- **Panjang OTP:** 4 digit untuk semua alur (FR-061). Usulan 6 digit untuk Admin (PD-06) belum diputuskan; dapat diatur lewat `OTP_DIGITS_ADMIN`.

## KI-04 — Kunci data dari env, bukan KMS (deviasi TD-08)

- `ENCRYPTION_KEY` (AES-256-GCM, kolom PII + DEK berkas), `HMAC_KEY`, dan `SESSION_SECRET` dibaca dari env.
- TD-08 meminta KMS cloud, tetapi penyedia cloud belum dipilih (PD-05).
- Envelope encryption berkas sudah memakai DEK per berkas, sehingga penggantian pembungkus DEK ke KMS cukup di `CryptoService`.
- **Wajib sebelum produksi.**

## KI-05 — Admin: izin khusus dengan tepat 2 Admin

- **Masalah.** Dengan hanya 2 Admin, permintaan `BERI_IZIN` empat-mata **tidak dapat selesai**. Pengaju harus berbeda dari target, dan pemutus harus berbeda dari pengaju dan target. Jadi Admin ketiga dibutuhkan.
- **Development.** Seed dan test memberi izin langsung dan mencatatnya di audit sebagai `DEV_SEED_ADMIN_PERMISSION`. Ini **hanya** di skrip development, tanpa endpoint.
- **Butuh keputusan PM:** minimal 3 Admin aktif (rekomendasi PD-03), atau aturan khusus pemberian izin awal saat bootstrap.

## KI-06 — Job terjadwal: kandidat tanpa kunci + cek ulang di dalam kunci

- State machine §10 meminta `FOR UPDATE SKIP LOCKED` per baris.
- Implementasi memilih kandidat tanpa kunci, lalu memproses setiap baris dalam transaksinya sendiri. Kunci diambil dengan **urutan baku** (donations → aid_requests → matches → shipments → shipping_quotes), dan kondisi tenggat/status **diperiksa ulang** di dalam kunci.
- Alasannya: mengunci `matches` lebih dulu melanggar urutan kunci dan berisiko deadlock dengan endpoint.
- Hasilnya setara: dua worker paralel tidak menghasilkan transisi ganda. Ini diuji: dua `expireMatches()` paralel menghasilkan tepat 1 transisi.
- Logika job ada di `JobsService` (tanpa pg-boss) agar dapat diuji dengan `Clock`. `src/worker` hanya menjadwalkan.

## KI-07 — Job yang belum diterapkan

Diterapkan:
- `match.expire`, `quote.expire`, `food.expire`, `invite.expire`;
- `account.erase`, `outbox.dispatch`;
- `retention.run` (sebagian), `audit.verify`.

**Belum:**
- `shipment.details-escalation` (FR-138);
- `receipt.reminder` (FR-135), yang harus melewati pengiriman dengan laporan KENDALA terbuka;
- `admin-request.expire`;
- `invariants.check`;
- `legal-hold.review`. Penanda `reviewOverdue` sudah ada di `GET /admin/legal-holds`.

Retensi yang belum diterapkan:
- dokumen organisasi nonaktif;
- foto bukti 730 hari;
- `change_history` 730 hari;
- arsip audit 5 tahun.

## KI-08 — OpenAPI dihasilkan dari kode

- `npm run openapi:generate` membangun aplikasi tanpa DB dan tanpa port, lalu menulis:
  - `docs/api/openapi.json`;
  - `openapi.yaml` (lewat `redocly bundle`);
  - `api-endpoint-matrix.md`;
  - `api-error-catalog.md`.
- Setiap operasi memuat `x-access` dan `x-implementation-status`.
- CI gagal bila berkas di repo berbeda dari hasil generate.

## KI-09 — Kolom `date` dibaca sebagai string

- Tipe PostgreSQL `date` (mis. `legal_holds.review_by`, `field_visits.visited_on`) dikembalikan `'YYYY-MM-DD'`.
- Alasannya: konversi bawaan `pg` ke `Date` lokal menggeser hari pada zona WIB.

## KI-10 — Dasbor publik tanpa nama organisasi

- FR-055 mengizinkan nama organisasi bila organisasi setuju, tetapi persetujuan itu belum ada di skema.
- Karena itu nama **tidak pernah** ditampilkan (status endpoint `partial`).
- Bulan pada metrik dihitung dalam UTC. Untuk WIB, perbedaannya 7 jam di batas bulan.

## KI-11 — Bug yang ditemukan oleh test

- **Validasi butir checklist.** Pola `^CK-[A-Z]{3}-\d{2}$` menolak `CK-CP-xx`, sehingga **CP tidak pernah bisa diverifikasi lewat API** dan alur organisasi buntu. Diperbaiki menjadi `{2,3}` dan dicakup test e2e alur penuh.
