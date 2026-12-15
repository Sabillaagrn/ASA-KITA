# ASA KITA — Backend

Backend platform **hibah barang/makanan** ASA KITA. Penerima adalah **organisasi** (bukan individu), dengan CP Utama dan CP Operasional. Arsitekturnya *modular monolith* NestJS + PostgreSQL.

> MVP **tidak** mencakup donasi uang, penggalangan dana, payment gateway, atau pemrosesan pembayaran.

**Status:** pengembangan (Task 05).
- Semua fitur inti dan modul pendukung sudah terimplementasi dan diuji otomatis.
- **Belum siap produksi.** Penyedia WhatsApp (OTP) belum dipilih, dan storage/KMS cloud belum ditentukan.
- Rincian status: [docs/development/IMPLEMENTATION-PROGRESS.md](docs/development/IMPLEMENTATION-PROGRESS.md) dan [docs/architecture/decisions.md](docs/architecture/decisions.md).

## Untuk tim Frontend: mulai di sini

Tim FE cukup membaca folder **`docs/api/`**. Folder lain (`src/`, `test/`, `database/`, `scripts/`, `docs/development/`, `docs/source/`) adalah urusan backend dan boleh dilewati.

Baca berurutan:

| # | File | Isi |
|---|---|---|
| 1 | [docs/api/panduan-integrasi-frontend.md](docs/api/panduan-integrasi-frontend.md) | **Wajib dibaca pertama.** Aturan dasar: base URL, cookie + CSRF, `Idempotency-Key`, format respons, paginasi. Juga pemetaan layar Figma ke endpoint. |
| 2 | [docs/api/frontend-api-status.md](docs/api/frontend-api-status.md) | Fitur mana yang sudah siap, sebagian, mock, atau belum ada. |
| 3 | [docs/api/api-flow-examples.md](docs/api/api-flow-examples.md) | Contoh urutan request untuk alur utama (registrasi, pengajuan, hibah, pengiriman). |
| 4 | [docs/api/api-error-catalog.md](docs/api/api-error-catalog.md) | Daftar `error.code` dan cara menanganinya di UI. |
| 5 | [docs/api/openapi.yaml](docs/api/openapi.yaml) | Kontrak lengkap semua endpoint. Bisa dibuka di Swagger Editor atau Postman (Import). |
| — | [docs/api/api-endpoint-matrix.md](docs/api/api-endpoint-matrix.md) | Tabel ringkas semua endpoint, siapa yang boleh mengakses, dan statusnya. |
| — | [docs/api/api-changelog.md](docs/api/api-changelog.md) | Perubahan kontrak API dari waktu ke waktu. |

Dua cara mencoba API:
- **Tanpa backend (paling cepat).** Cukup Node.js, tanpa `npm install`: `node scripts/mock-server.js` → `http://localhost:4010/api/v1`. Server ini mengembalikan contoh respons dari OpenAPI. Untuk mencoba respons error, kirim header `Prefer: code=409` (atau kode lain).
- **Backend asli.** Ikuti "Mulai cepat" di bawah. Swagger UI tersedia di `http://localhost:3000/docs`. Di mode development, kode OTP tidak terkirim ke WhatsApp; kode itu muncul di log terminal backend.

## Stack

| Bagian | Pilihan |
|---|---|
| Runtime | Node.js ≥ 22.12, TypeScript ~5.9 |
| Framework | NestJS 11 (CommonJS) + Express |
| Database | PostgreSQL 16, Kysely 0.28 (+ kysely-codegen), migrasi SQL eksplisit (`database/migrations`) |
| Job | pg-boss 10 (`src/worker`) |
| Lainnya | decimal.js (skor), zod (env), class-validator, argon2, helmet, @nestjs/swagger, @aws-sdk/client-s3 |
| Test | Jest 29 + ts-jest + supertest (proyek unit / integration / e2e) |

## Mulai cepat (development)

```bash
cp .env.example .env              # isi DATABASE_PASSWORD, SESSION_SECRET, ENCRYPTION_KEY, HMAC_KEY (lihat komentar di file)
docker compose up -d db           # PostgreSQL 16 (port host: DB_HOST_PORT, default 5432)
npm ci
npm run migration:latest
SEED_PASSWORD='<sandi-kuat-sementara>' npm run seed   # data DUMMY (menolak jalan di production)
npm run dev                       # API di http://localhost:3000/api/v1 — Swagger: /docs
npm run worker                    # (terminal lain) job terjadwal pg-boss
```

Panduan lengkap: [docs/development/development-setup.md](docs/development/development-setup.md).

## Perintah penting

| Perintah | Fungsi |
|---|---|
| `npm run build` / `npm run typecheck` / `npm run lint` | Build, cek tipe, lint |
| `npm test` | Test unit (tanpa DB) |
| `npm run test:integration` / `npm run test:e2e` / `npm run test:all` | Test dengan DB `asa_kita_test` (dibuat & di-reset otomatis) |
| `npm run migration:latest` / `migration:status` / `migration:reset` | Migrasi (reset hanya development/test) |
| `npm run seed` | Seed DUMMY (wajib `SEED_PASSWORD`, tanpa sandi bawaan) |
| `npm run worker` | Worker pg-boss |
| `npm run openapi:generate` / `npm run openapi:lint` | OpenAPI dari kode + lint Redocly |
| `npm run mock:api` | Mock server dari contoh OpenAPI (port 4010) untuk FE |
| `npm run secrets:check` | Pemeriksa rahasia sederhana |
| `npm run quality-gate` | Lint → typecheck → build → semua test → OpenAPI → secrets |

## Struktur

```
src/
  bootstrap.ts, main.ts          # createApp (Helmet, CORS, envelope, Swagger), entry API
  config/                        # validasi env (zod)
  common/                        # error catalog, decorators (@Auth, @ApiDoc), interceptor, pagination
  database/                      # DatabaseService (Kysely), tipe hasil codegen
  infrastructure/                # clock, crypto (AES-GCM, HMAC, envelope), storage (local/S3), WhatsApp (mock)
  modules/                       # auth, admin, organizations, donors, files, verification, master-data,
                                 # aid-requests, donations, matching, shipments, notifications, audit-admin,
                                 # legal-holds, appeals (+ reports), reporting, jobs, platform, domain
  worker/                        # pg-boss: worker.ts (jadwal), main.ts (proses terpisah)
database/migrations/             # 0001 skema, 0002 data referensi
scripts/                         # migrate, seed, bootstrap-admin, generate-openapi, mock-server, check-secrets
test/                            # unit/, integration/, e2e/, helpers/
docs/                            # api/, architecture/, development/, requirements/, source/ (Task 02/04, SKPL v0.2)
```

## Dokumentasi

| Tema | Dokumen |
|---|---|
| Kontrak API (dihasilkan dari kode) | [docs/api/openapi.yaml](docs/api/openapi.yaml), [matriks endpoint](docs/api/api-endpoint-matrix.md), [katalog error](docs/api/api-error-catalog.md) |
| Integrasi FE | [panduan](docs/api/panduan-integrasi-frontend.md), [status per endpoint](docs/api/frontend-api-status.md), [contoh alur](docs/api/api-flow-examples.md), [changelog API](docs/api/api-changelog.md) |
| Kebutuhan | [SKPL v0.3 (final, acuan resmi)](docs/requirements/SKPL-ASA-KITA-v0.3.md); versi sebelumnya: [SKPL v0.2](docs/source/skpl-v0.2-asa-kita.md) |
| Arsitektur | [keputusan implementasi](docs/architecture/decisions.md), rancangan: `docs/source/task-04-*.md` |
| Pengembangan | [setup](docs/development/development-setup.md), [git](docs/development/git-workflow.md), [database](docs/development/database-guide.md), [testing](docs/development/testing-guide.md), [backup](docs/development/backup-restore.md), [deployment](docs/development/deployment-guide.md), [keamanan](docs/development/security-checklist.md) |

## Aturan yang dijaga kode

- **Privasi Donatur.** CP tidak pernah menerima identitas/kontak/alamat Donatur (proyeksi per audiens). Admin butuh izin `AKSES_IDENTITAS_DONATUR` + step-up + tujuan, dan setiap akses diaudit.
- **Audit.** Audit append-only berantai hash dengan pseudonim. Teks bebas disimpan terpisah di `change_history`, yang dapat diredaksi.
- **Skor matching.** S = 0,35U + 0,25K + 0,20L + 0,20P (decimal, HALF_UP). Ranking deterministik. Alokasi ganda dicegah oleh kunci baris + indeks unik parsial.
- **Ongkir.** Pengiriman berongkir tidak bisa maju tanpa persetujuan CP. Ini dijaga trigger DB I-3.

Lisensi: belum ditentukan (milik proyek ASA KITA).
