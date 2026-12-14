# Panduan Testing

Jest 29 + ts-jest dengan tiga project (`jest.config.js`).

| Project | Lokasi | Butuh DB | Perintah |
|---|---|---|---|
| unit | `test/unit/**/*.spec.ts` | tidak | `npm test` |
| integration | `test/integration/**/*.spec.ts` | ya | `npm run test:integration` |
| e2e | `test/e2e/**/*.e2e-spec.ts` (supertest ke `createApp`) | ya | `npm run test:e2e` |
| semua | | ya | `npm run test:all` (`--runInBand`) |

## Database test
- Test integration dan e2e **selalu** memakai DB terpisah `asa_kita_test`, atau `TEST_DATABASE_NAME`. Namanya wajib berakhiran `_test`. Bila tidak, test menolak jalan.
- Setiap suite me-reset skema (`migration reset` + `latest` + data referensi). Karena itu wajib `--runInBand`.
- Kunci kriptografi test dibangkitkan acak per proses. Tidak ada rahasia yang tertanam di kode test.
- Koneksi memakai `DATABASE_HOST/PORT/USER/PASSWORD` dari `.env` atau environment. User DB harus boleh `CREATE DATABASE` saat pertama kali.

## Cakupan per suite
| Suite | Isi |
|---|---|
| `unit/scoring.spec.ts` | Golden KU-1..KU-8, contoh SKPL §8.4, half-up, pemecah seri |
| `unit/haversine-filters-rank.spec.ts` | Haversine, filter E1–E8, ranking |
| `unit/display-step.spec.ts` | Langkah tampilan SKPL §7.5 |
| `unit/audit-chain.spec.ts` | Kanonikalisasi & hash rantai audit |
| `integration/audit-chain.spec.ts` | Rantai di PostgreSQL: paralel, append-only, deteksi perubahan, redaksi |
| `integration/jobs.spec.ts` | Job tenggat (match/quote/food/invite), retensi + legal hold, outbox, verifikasi audit, penghapusan akun |
| `e2e/auth-rbac.e2e-spec.ts` | Registrasi, OTP, login, RBAC, step-up, CSRF, idempotensi |
| `e2e/full-flow.e2e-spec.ts` | Alur penuh Metode 2: organisasi → verifikasi → pengajuan → hibah → kandidat → matching (konkurensi) → ongkir → kirim → terima → selesai; privasi CpShipmentView; trigger I-3 |
| `e2e/support-modules.e2e-spec.ts` | Notifikasi, audit Admin, identitas Donatur, legal hold, banding, laporan, metrik publik, KPI, pencarian |

## Helper
- `test/helpers/app.ts`: membuat aplikasi Nest untuk e2e, plus helper login/step-up.
- `test/helpers/scenario.ts`: membangun skenario lewat API (organisasi terverifikasi, Donatur, pengajuan, hibah, pengiriman yang sudah dikirim).
- Waktu dikendalikan dengan `Clock.setFixed/advance` untuk menguji tenggat.

## Aturan
- Jangan menandai atau mendokumentasikan test sebagai lulus sebelum benar-benar dijalankan.
- Bug yang ditemukan test diperbaiki di kode, bukan dengan melonggarkan test (lihat KI-11 di `docs/architecture/decisions.md`).
- Belum ada test otomatis untuk: Metode 1 (pernyataan Rp0 dan penawaran Donatur), `config-versions`, `score-replays`, alih CP Utama, dan penghapusan akun lewat HTTP.
