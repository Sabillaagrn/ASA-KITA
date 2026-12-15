# Progres Implementasi — ASA KITA Backend

Status per 2026-12-15 00:42 WIB, branch `feature/testing-seed`. Dokumen ini hanya mencatat yang benar-benar ada dan benar-benar dijalankan.

## Hasil quality gate (dijalankan nyata, 2026-12-15, Node 22.22.2, PostgreSQL 16 di Docker)
| Langkah | Perintah | Hasil |
|---|---|---|
| Build | `npm run build` | exit 0 |
| Lint | `npm run lint` | exit 0. Run pertama gagal: 28 error `no-useless-escape` di `scripts/generate-openapi.ts`. Sudah diperbaiki, lalu lint diulang dan lulus. |
| Typecheck | `npm run typecheck` | exit 0 |
| Migrasi | `npm run migration:latest` | exit 0. "Tidak ada migrasi baru" (0001 dan 0002 sudah terapan) |
| Seed | `SEED_PASSWORD=… npm run seed` | exit 0. Data DUMMY: 6 kecamatan, 7 item katalog, 3 kurir, 4 kata terlarang. Akun yang sudah ada dilewati (idempoten). |
| Test | `npm run test:all` | **9/9 suite, 138/138 test lulus, 0 gagal** (105 detik) |
| OpenAPI | `npm run openapi:generate` + `npm run openapi:lint` | 114 path, 128 operasi (125 implemented, 3 partial). Redocly: valid, 1 warning (`no-ambiguous-paths`). Berkas hasil generate tidak berubah dari versi yang di-commit. |
| Rahasia | `npm run secrets:check` | 169 berkas, tidak ada temuan |

### Rincian test
| Project | Suite | Test |
|---|---|---|
| unit | scoring (KU-1..KU-8, §8.4), haversine-filters-rank (E1–E8), display-step (§7.5), audit-chain | 4 suite |
| integration | audit-chain (PostgreSQL), jobs (job tenggat, retensi, outbox, audit, erase) | 2 suite |
| e2e | auth-rbac, full-flow (Metode 2, 17 langkah), support-modules | 3 suite |
| **Total** | 9 suite | 138 test |

## Verifikasi lain yang dijalankan
- Worker berjalan 70 detik terhadap DB dev. Ada 8 jadwal di `pgboss.schedule` (tz Asia/Jakarta). Selama jendela itu tidak terlihat eksekusi job terjadwal; eksekusi job diuji lewat `JobsService` di integration test.
- `docker build` berhasil (exit 0). Smoke test container: migrasi berstatus terapan, `/api/v1/health` 200, `/api/v1/me` 401, proses berjalan sebagai user `node`.
- `docker compose config` valid.
- Mock server: 200 dengan contoh respons, `Prefer: code=409` menghasilkan 409, path tidak dikenal 404.
- `secrets:check` menangkap kunci AWS palsu (uji positif, exit 1). Berkas uji sudah dihapus.

## Sudah ada
- Fondasi, auth/RBAC/sesi/CSRF/step-up, governance Admin, organisasi/CP, berkas, Donatur, verifikasi Admin, master data, pengajuan, hibah, matching, pengiriman.
- Modul pendukung:
  - notifikasi (outbox, in-app + WA mock);
  - audit-log Admin, cek integritas (partial), change-history, identitas Donatur;
  - legal hold, banding, laporan;
  - dasbor publik (partial), KPI, pencarian ID.
- Worker pg-boss: `match.expire`, `quote.expire`, `food.expire`, `invite.expire`, `account.erase`, `outbox.dispatch`, `retention.run`, `audit.verify`.
- Seed DUMMY. Konfigurasi Jest unit/integration/e2e.
- Dockerfile, docker-compose, CI (tanpa deploy), OpenAPI generate/lint, mock server, check-secrets.
- Dokumentasi: README, CONTRIBUTING, CHANGELOG, docs/api/*, docs/development/*, docs/architecture/decisions.md, SKPL v0.3 (**final, disetujui Tim Proyek ASA KITA 15 Des 2026**).

## Belum ada
Detail ada di `docs/api/frontend-api-status.md` dan `docs/architecture/decisions.md` KI-07.
- Job: eskalasi rincian (FR-138), pengingat konfirmasi (FR-135), kedaluwarsa permintaan Admin, cek invarian, tinjauan legal hold, replay `erasure_ledger`.
- CRUD Admin: kata terlarang, kecamatan, mitra pendukung, relawan.
- Antrean eskalasi, Web Push, geocoding (FR-116), watermark pratinjau (FR-072), tren mingguan / S2.
- WhatsApp nyata (PD-04), KMS (PD-05), backup otomatis, pemantauan.
- Test otomatis untuk: Metode 1, revisi ongkir, konfigurasi berversi / replay skor / kalibrasi, alih CP Utama, reset sandi, ganti nomor, penangguhan/tanda/bias. Uji kinerja juga belum ada.
