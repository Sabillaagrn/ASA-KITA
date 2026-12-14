# Panduan Deployment

> **Status: belum siap production.** Tidak ada deploy otomatis, dan CI sengaja tidak memiliki langkah deploy. Lihat "Blokir production" di bawah.

## Artefak
- Image Docker multi-stage (`Dockerfile`, Node 22 bookworm-slim, user non-root `node`, HEALTHCHECK `GET /api/v1/health`).
  - API: `node dist/src/main.js` (CMD bawaan)
  - Worker: `node dist/src/worker/main.js`
  - Migrasi: `node dist/scripts/migrate.js latest`
- Contoh komposisi: `docker compose --profile app up` menjalankan `db`, `migrate` (sekali jalan), `api`, dan `worker`.

```bash
docker build -t asa-kita-backend:<versi> .
docker compose --profile app run --rm migrate
docker compose --profile app up -d api worker
curl -fsS http://localhost:3000/api/v1/health
```
Build image dan smoke test di atas sudah dijalankan secara lokal: migrasi berstatus terapan, health 200, `/me` 401, proses berjalan sebagai user `node`.

## Topologi target (Task 04)
- 2 instance API + 1 worker, DB PostgreSQL 16 terkelola dengan HA, object storage S3-compatible, KMS, region Jakarta.
- Rilis manual dengan persetujuan, memakai blue-green atau rolling.
- Migrasi bersifat expand → migrate → contract agar rollback aplikasi aman.
- Set `WORKER_ENABLED_IN_API=false` di API. Job hanya dijalankan oleh proses worker.

## Variabel production wajib
Validasi env (`src/config/env.ts`) **menolak start** bila salah satu kondisi berikut terjadi di `NODE_ENV=production`:
- `WHATSAPP_PROVIDER=mock`;
- `STORAGE_DRIVER=local`;
- `COOKIE_SECURE=false`;
- kunci bukan 64 karakter hex.

Rahasia diambil dari secret manager penyedia, bukan dari berkas `.env` di image. `.dockerignore` mengecualikan `.env`.

## Blokir production (butuh keputusan PM)
| ID | Hal | Dampak |
|---|---|---|
| PD-04 | Penyedia WhatsApp Business belum dipilih | OTP tidak bisa terkirim, jadi registrasi, login Admin (step-up), dan reset sandi tidak bisa dipakai. **Autentikasi production belum siap.** |
| PD-05 | Penyedia cloud + KMS | Kunci masih dari env (KI-04). Backup dan PITR belum ada. |
| PD-03 | Prosedur bootstrap Admin + minimal 3 Admin | Dengan tepat 2 Admin, permintaan empat-mata `BERI_IZIN` bisa buntu (KI-05). |
| RD-10/RD-13 | Validasi hukum retensi | Job retensi memakai nilai bawaan SKPL §9.4. |
| — | Konfigurasi skor versi 1 ditinjau PM (RD-01..RD-08) | Bobot dan parameter saat ini adalah nilai bawaan. |

## Pemantauan (belum ada)
Belum ada metrik, peringatan, atau tracing. Yang sudah ada: log JSON terstruktur dengan `requestId` dan redaksi PII, serta job `audit.verify` harian yang mencatat hasilnya di log.
