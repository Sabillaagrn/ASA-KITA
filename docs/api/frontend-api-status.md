# Status API untuk Frontend

Per 2026-12-15, branch `feature/testing-seed`. Status per operasi (128 operasi) ada di [api-endpoint-matrix.md](api-endpoint-matrix.md); berkas itu dihasilkan dari kode.

## Arti status

- **implemented** — berjalan di backend nyata dengan DB. Kolom "Diuji" menyatakan apakah alurnya dicakup test otomatis yang **benar-benar dijalankan dan lulus**.
- **partial** — berjalan, tetapi sebagian perilaku SKPL belum ada (rinciannya di kolom catatan).
- **mock-only** — respons nyata, tetapi efek ke luar disimulasikan. Contoh: OTP/WhatsApp hanya ke `MockMessageSender`, tidak ada pesan WA sungguhan.
- **not-implemented** — belum ada endpoint. FE boleh memakai `npm run mock:api` **hanya** untuk endpoint yang ada di OpenAPI. Endpoint not-implemented tidak ada di mock.

## Ringkasan per area

| Area | Endpoint utama | Status | Diuji | Catatan untuk FE |
|---|---|---|---|---|
| Registrasi, OTP, login, reset sandi | `/auth/*` | **mock-only** (pengiriman WA) | ya (e2e auth-rbac) | Login hanya No. WA + sandi (RD-15). OTP 4 digit tidak terkirim ke WA nyata; di development, kode dicetak ke log server (nomor dimasking). Produksi diblokir sampai PD-04. |
| Step-up Admin | `/auth/step-up/request`, `/auth/step-up` | mock-only (WA) | ya | Token diganti setelah step-up; token lama 401. Tindakan berisiko perlu step-up ≤ 15 menit (`STEP_UP_REQUIRED`). |
| Profil saya, peran aktif, consent, ganti nomor, hapus akun | `/me*` | implemented | sebagian (`/me`, riwayat akses berkas) | `POST /me/active-role` untuk SC-N16. |
| Organisasi & CP | `/organizations*`, `/invitations/{token}/accept` | implemented | ya (alur penuh, undangan via job) | Pendaftar = CP Utama. Berkas wajib: DOK_ORGANISASI (organisasi), KTP + SURAT_CP (CP). |
| Berkas | `/files/upload-intents` → `PUT /files/{id}/content` → `GET /files/{id}/view-url` | implemented / view-url **partial** | ya | Unggah 2 langkah; JPEG/PNG/PDF ≤ 5 MB, dicek magic bytes. URL lihat sementara. Watermark pratinjau Admin belum ada. |
| Profil Donatur | `/donor-profile*` | implemented | ya | Mode anonim (FR-071). |
| Verifikasi Admin | `/admin/queues/{type}`, `/admin/subjects/{type}/{id}*` | implemented | ya | Checklist dulu (`PUT …/checklist`), lalu keputusan. |
| Pengajuan | `/aid-requests*` | implemented | ya | Kuota 2 aktif; pengecualian lewat banding KEBUTUHAN_MENDESAK (dipakai otomatis). `displayStep` §7.5 sudah dihitung backend. |
| Hibah | `/donations*` | implemented | ya (barang & makanan) | Makanan: `isHalal`, `isSealed`, `bestBefore` ≥ +2 jam. |
| Kandidat & matching (Admin) | `/admin/candidate-runs`, `/admin/matches`, `/admin/match-queue` | implemented | ya (+ konkurensi 201/409) | Skor = string desimal (`sStored`); tampilkan `sDisplay`. Persentase "kecocokan" tidak ditampilkan (SKPL §11.1). |
| Matching (Donatur) | `/donor/matches*` | implemented | ya | Metode 1 menampilkan data organisasi; Metode 2 hanya kategori + kecamatan. |
| Pengiriman | `/shipments/*`, `/admin/shipments/*`, `/donor/shipments/*` | implemented | ya (Metode 2 penuh; Metode 1 belum diuji otomatis) | Proyeksi per peran: CP **tidak** pernah menerima identitas Donatur. |
| Notifikasi | `GET /notifications`, `POST /notifications/{id}/read` | implemented | ya | `meta.unreadCount`. Diisi worker `outbox.dispatch` setiap menit. |
| Banding & laporan | `/appeals`, `/reports`, `/admin/appeals/*`, `/admin/reports/*` | implemented | ya | — |
| Audit & privasi Admin | `/admin/audit-log`, `/admin/change-history/{id}`, `/admin/donors/{id}/identity`, `/admin/legal-holds*` | implemented | ya | — |
| Cek integritas audit | `POST /admin/audit-integrity-checks` | **partial** | ya | Satu segmen (belum per segmen). |
| Dasbor publik | `GET /public/metrics` | **partial** | ya | Sel < 5 → `"<5"`; nama organisasi tidak ditampilkan (persetujuan belum dimodelkan). |
| KPI & pencarian Admin | `GET /admin/kpis`, `GET /admin/search?id=` | implemented | ya | — |
| Tata kelola Admin | `/admin/admin-requests*`, `/admin/admins*`, `/admin/conflict-declarations`, `/auth/admin-activation` | implemented | sebagian | Dengan tepat 2 Admin, BERI_IZIN tidak bisa selesai (perlu Admin ke-3, butuh keputusan PM). |
| Konfigurasi berversi & replay skor | `/admin/config-versions*`, `/admin/score-replays` | implemented | belum | — |
| Master data | `/master/*` (publik), `/admin/master/catalog-items/{id}`, `/admin/master/courier-services*` | implemented | sebagian | — |

## Belum ada (not-implemented)

| Kebutuhan | SKPL | Dampak ke FE |
|---|---|---|
| CRUD Admin: kata terlarang, kecamatan, mitra pendukung, relawan | FR-058, FR-059, FR-062, FR-063, FR-075 | Layar F 5A-8 / pengelolaan master belum bisa disambungkan. Data saat ini diisi lewat migrasi/seed. |
| Antrean eskalasi (`/admin/queues/eskalasi`) + job eskalasi rincian & pengingat konfirmasi | FR-135, FR-138 | SC-N12 belum punya data. |
| Web Push | §11.2 | Hanya notifikasi dalam aplikasi + WhatsApp (mock). |
| Kecamatan dari lokasi perangkat (geocoding) | FR-116 | F 2A-Modal: FE memakai pin peta + daftar `/master/districts` (TI-07). |
| Persetujuan organisasi untuk tampil di dasbor publik | FR-055 | Nama organisasi tidak pernah tampil. |
| Antrean tinjauan legal hold (job harian) | FR-128 | Gunakan `reviewOverdue` di `GET /admin/legal-holds`. |
| Integrasi kurir / pembayaran | A9, BR-11 | Di luar MVP; pemesanan kurir dicatat manual. |
