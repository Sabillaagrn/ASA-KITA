# Changelog

Format mengikuti [Keep a Changelog](https://keepachangelog.com/id/1.1.0/). Versi belum dirilis; semua isi di bawah ada di branch `develop`.

## [Unreleased]

### Ditambahkan
- Fondasi NestJS 11 + PostgreSQL 16 + Kysely:
  - migrasi 0001 (skema Task 04) dan 0002 (data referensi);
  - envelope respons dan katalog error;
  - idempotensi, rate limit, Helmet/CORS, log JSON tanpa PII.
- Auth & RBAC:
  - registrasi + OTP, login No. WA + sandi, sesi opaque + CSRF, step-up Admin, reset sandi;
  - ganti nomor, consent, penghapusan akun (tombstone + crypto-shredding).
- Governance Admin: bootstrap 2 Admin lewat CLI, permintaan empat-mata, konflik kepentingan.
- Organisasi & CP (CP Utama/Operasional, undangan, izin, alih CP Utama), berkas terenkripsi envelope, profil Donatur.
- Verifikasi Admin: antrean, checklist, keputusan, permintaan KTP, kalibrasi, tanda, penangguhan, duplikat, kunjungan lapangan.
- Pengajuan (kuota, kata terlarang, pratinjau, revisi, pengecualian kuota lewat banding) dan hibah (barang/makanan).
- Matching skor `score-v1`:
  - filter E1–E8, snapshot immutable;
  - alokasi ganda dicegah lewat kunci baris dan indeks unik;
  - konfigurasi berversi, replay skor.
- Pengiriman:
  - Metode 1 dan Metode 2, penawaran dan persetujuan ongkir, revisi ongkir;
  - dispatch, konfirmasi terima, penyelesaian;
  - batal/gagal dengan efek berantai.
- Modul pendukung:
  - notifikasi in-app + WA (mock) lewat outbox;
  - audit-log Admin, cek integritas, change-history, akses identitas Donatur;
  - legal hold, banding, laporan;
  - dasbor publik, KPI Admin, pencarian ID.
- Worker pg-boss: job match/quote/food/invite expire, account.erase, outbox.dispatch, retention.run, audit.verify.
- Seed DUMMY development (menolak jalan di production).
- Jest unit/integration/e2e (golden KU-1..KU-8, E1–E8, alur penuh, konkurensi, audit, job).
- Infrastruktur:
  - Dockerfile multi-stage, docker-compose PG16;
  - CI GitHub Actions tanpa deploy;
  - OpenAPI generate + lint, mock server, check-secrets.
- Dokumentasi: README, docs/api, docs/development, docs/architecture/decisions.md, dan SKPL v0.3 (final, disetujui Tim Proyek ASA KITA 15 Des 2026; dokumen utuh 17 bagian).

### Diperbaiki
- `sDisplay` memakai half-up (`roundHalfUp`), bukan `Math.round`.
- Regex kode checklist CP (`CK-CP-xx`).
- Kolom `DATE` dibaca sebagai string (tidak lagi bergeser zona waktu).

### Diketahui belum ada
Lihat [docs/api/frontend-api-status.md](docs/api/frontend-api-status.md) bagian not-implemented dan [docs/architecture/decisions.md](docs/architecture/decisions.md) KI-07.
