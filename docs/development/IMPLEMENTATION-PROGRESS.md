# Progres Implementasi — ASA KITA Backend

Status per 2026-12-14 18:10 WIB. Dokumen ini jujur: hanya mencatat yang benar-benar ada.

## Sudah ditulis dan lolos `tsc --noEmit`
- Fondasi: NestJS 11 (CJS), PostgreSQL 16, Kysely, migrasi SQL eksplisit (0001 skema lengkap Task 04, 0002 data referensi), envelope respons, error catalog, idempotency, rate limit, Helmet/CORS, request-id, logger JSON dengan redaksi PII, Swagger di /docs.
- Auth & RBAC: registrasi + OTP, login, sesi opaque (Bearer/cookie + CSRF), step-up OTP Admin, reset sandi, ganti nomor, consent, penghapusan akun (tombstone + crypto-shredding).
- Governance Admin: bootstrap 2 Admin, permintaan empat-mata, cabut izin, deklarasi konflik kepentingan.
- Organisasi & CP (CP Utama/Operasional, undangan, izin, alih CP Utama), berkas (envelope encryption, strip EXIF, URL sementara + audit akses), profil Donatur.
- Verifikasi Admin: antrean, panel subjek, checklist, keputusan (BR-19, BR-29), minta KTP, kalibrasi, tanda, penangguhan/pemulihan, duplikat, kunjungan lapangan.
- Master data, pengajuan (kuota, kata terlarang, pratinjau, revisi, batal, displayStep §7.5).
- Hibah (barang/makanan, alamat terenkripsi, PD-07 verifikasi ulang, tarik).
- Matching: skor desimal half-up (score-v1), filter E1–E8, kandidat + snapshot, buat matching (kunci baris + indeks unik), persetujuan/penolakan Donatur, evaluasi bias, replay skor, konfigurasi berversi (empat-mata).
- Pengiriman: Metode 1 (pernyataan Rp0 / penawaran + rincian biaya), Metode 2 (kurir, relawan Rp0), persetujuan ongkir CP, pemesanan (Admin / organisasi), revisi ongkir, dispatch dengan CK-SHP otomatis, batal/gagal dengan efek berantai, konfirmasi terima, status bayar (laporan SELISIH_ONGKIR), penyelesaian + pemenuhan.

## Belum dikerjakan
- Modul pendukung: notifikasi, tampilan audit-log + cek integritas via API, change-history, identitas Donatur, legal hold, laporan, banding, metrik publik, KPI Admin.
- Worker pg-boss (tenggat matching/ongkir/makanan, outbox, penghapusan akun, retensi).
- Seed dummy, konfigurasi Jest dan seluruh test. **Belum ada test yang dijalankan.**
- Docker Compose, Dockerfile, CI, OpenAPI yaml + lint, mock server, check-secrets.
- Dokumen: README, SKPL v0.3, docs/api/*, panduan integrasi FE, dll.

## Verifikasi yang benar-benar dijalankan
- Migrasi 0001 dan 0002 berhasil di PostgreSQL 16 lokal.
- Smoke test (fase fondasi): GET /api/v1/health → 200, GET /api/v1/me tanpa token → 401 dalam format error, /docs → 200.
- `tsc --noEmit` lolos untuk seluruh kode saat ini.
