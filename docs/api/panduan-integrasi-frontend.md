# Panduan Integrasi Frontend — ASA KITA API

Untuk tim PWA. Kontrak lengkap: [openapi.yaml](openapi.yaml) (Swagger UI di `/docs` saat API berjalan). Status per endpoint: [frontend-api-status.md](frontend-api-status.md). Contoh alur: [api-flow-examples.md](api-flow-examples.md). Figma "ICT - Islam" hanya dijadikan **referensi baca**; dokumen ini tidak mengubah desain.

## 1. Dasar

| Hal | Aturan |
|---|---|
| Base URL | `{APP_URL}/api/v1`. Mock tanpa backend: `npm run mock:api` → `http://localhost:4010/api/v1` |
| Autentikasi PWA | Cookie `asa_session` (HttpOnly) diset saat login/OTP. Untuk metode selain GET kirim header `X-CSRF-Token` = nilai cookie `asa_csrf`. Klien non-browser: `Authorization: Bearer <token>` |
| Idempotensi | **Setiap POST terautentikasi wajib** `Idempotency-Key` (8–80 karakter `[A-Za-z0-9_-]`, mis. UUID). Simpan kunci yang sama untuk retry (FR-079, draf offline); replay mengembalikan respons sama + header `Idempotent-Replayed: true`. Kunci sama dengan body berbeda → 422 |
| Versi | Transisi status mengirim `version` objek yang dilihat pengguna; 409 `VERSION_CONFLICT` → muat ulang |
| Respons | Sukses `{ success, data, meta: { requestId, pagination? } }`; error `{ success:false, error: { code, message, details }, meta }`. Bercabang pada `error.code` ([katalog](api-error-catalog.md)) |
| Paginasi | `?limit=` (≤ 50) dan `?cursor=` dari `meta.pagination.nextCursor` |
| Waktu / uang / skor | ISO-8601 UTC; integer rupiah; skor string desimal (`sStored`) + `sDisplay` integer. Jangan tampilkan persen "kecocokan" |
| Peran | Satu akun bisa Donatur dan CP; peran aktif dipilih lewat `POST /me/active-role` (SC-N16). `GET /me` mengembalikan peran yang dimiliki |
| Bahasa | `message` sudah Bahasa Indonesia santun |

## 2. Frame Figma yang dirujuk SKPL → API

> **Catatan penting:** permintaan Task 05 menyebut layar **SC-01..SC-27**, tetapi daftar ID itu **tidak ada** di dokumen mana pun dalam repo (SKPL v0.2, Task 02, Task 04 hanya memakai ID frame Figma "F …" dan SC-N01..SC-N21). Tabel di bawah memetakan frame yang benar-benar dirujuk SKPL. **Daftar SC-01..SC-27 perlu dikirim PM/desainer** agar pemetaan dapat dilengkapi — kami tidak mengarang ID layar.

| Frame Figma | Isi (menurut SKPL) | Endpoint | Status | Penyesuaian / gap |
|---|---|---|---|---|
| F 0E | Draf offline | (klien) + `Idempotency-Key` | implemented | Simpan draf di perangkat; kirim ulang dengan kunci sama |
| F 2A | Registrasi | `POST /auth/register`, `GET /master/districts` | mock-only (OTP) | Field: nama, No. WA, kecamatan, sandi, usia ≥ 18, consent, email opsional |
| F 2A-1 | OTP | `POST /auth/otp/verify`, `/auth/otp/resend` | mock-only | 4 digit; kirim ulang ≥ 45 detik; 5 salah → kunci |
| F 2A-Modal | Lokasi → kecamatan | — | **not-implemented** | Geocoding belum ada (TI-07); pilih dari daftar kecamatan |
| F 2B | Login | `POST /auth/login` | mock-only | **Login email di frame dihapus** (RD-15) — hanya No. WA + sandi |
| F 2B-1 | Reset sandi, logout | `/auth/password-reset/*`, `/auth/logout` | mock-only | Semua sesi lama dicabut setelah reset |
| F 3P-3 | Buat pengajuan | `POST /aid-requests` | implemented | "Jumlah Tanggungan Keluarga" → `beneficiaries` + `vulnerableCount`; satu item katalog |
| F 3P-4 | Titik terima | — | dihapus SKPL | Pilihan titik terima oleh penerima dihapus |
| F 3P-5 | Pratinjau kartu | `POST /aid-requests/preview` | implemented | — |
| F 3P-8 | Konfirmasi penerimaan | `POST /shipments/{id}/receipt` | implemented | Teks "Konfirmasi & Selesaikan" → "Konfirmasi penerimaan"; 1–3 foto (`BUKTI_TERIMA`) |
| F 3P-9 | Banding / kebutuhan mendesak | `POST /appeals` | implemented | — |
| F 3P-10 | Riwayat akses berkas | `GET /me/file-access-history` | implemented | Tanpa identitas Admin |
| F 4D-3 | Daftar hibah + jadwal | `POST /donations` | implemented | Opsi metode kirim diganti SC-N07 |
| F 4D-9 | Preferensi Donatur | `PATCH /donor-profile` | implemented | Tanpa "riwayat publik" |
| F 5A / 5A-1 | Dasbor & antrean Admin | `GET /admin/kpis`, `GET /admin/queues/{type}`, `GET /admin/appeals`, `GET /admin/reports` | implemented | `slaBreached` per item |
| F 5A-3-Modal-Match | Modal match | `POST /admin/candidate-runs`, `POST /admin/matches` | implemented | Diperluas SC-N06 |
| F 5A-5 | Kalibrasi | `POST /admin/aid-requests/{id}/calibration` | implemented | Label "L • Lokasi" → "Lama menunggu" |
| F 5A-7 | Audit log | `GET /admin/audit-log`, `POST /admin/audit-integrity-checks` | implemented / partial | Diperluas SC-N21 |
| F 5A-8 | Mitra pendukung | — | **not-implemented** | FR-059 belum ada endpoint |

Penyesuaian teks lain (SKPL §11.1): nama individu (mis. "Ibu S.A.") → kategori organisasi.

## 3. Layar baru SC-N01..SC-N21 → API

| ID | Layar | Endpoint | Status |
|---|---|---|---|
| SC-N01 | Registrasi & profil organisasi | `POST /organizations`, `GET/PATCH /organizations/current`, `GET /master/org-categories` | implemented |
| SC-N02 | Unggah bukti organisasi & CP | `POST /files/upload-intents`, `PUT /files/{id}/content`, `POST /organizations/current/submit`, `POST /organizations/current/members/me/submit` | implemented |
| SC-N03 | Kelola CP | `POST /organizations/current/invitations`, `PUT …/members/{id}/permissions`, `POST …/members/{id}/deactivate`, `POST /organizations/current/primary-transfer` | implemented |
| SC-N04 | Antrean & verifikasi dengan checklist | `GET /admin/queues/{type}`, `GET /admin/subjects/{type}/{id}`, `PUT …/checklist`, `POST …/decision` | implemented |
| SC-N05 | Kurasi hibah (CK-ITM) | `/admin/subjects/HIBAH/{id}*` | implemented |
| SC-N06 | Kandidat, penjelasan skor, cross-check | `POST /admin/candidate-runs`, `GET /admin/candidate-runs/{id}`, `POST /admin/matches` | implemented |
| SC-N07 | Pilih metode + peringatan anonimitas | `POST /donor/matches/{id}/approve` (`acknowledgedAnonymityWarning`) | implemented |
| SC-N08 | Rincian Metode 1 | `PUT /donor/shipments/{id}/method1-details` | implemented (belum diuji otomatis) |
| SC-N09 | Rincian Metode 2 & pemesanan | `PUT /admin/shipments/{id}/method2-details`, `POST /admin/shipments/{id}/booking` | implemented |
| SC-N10 | Persetujuan ongkir & ulang | `POST /shipments/{id}/quotes/{quoteId}/approve|reject` | implemented |
| SC-N11 | Laporan kendala & selisih ongkir | `POST /reports`, `PUT /shipments/{id}/payment-status` | implemented |
| SC-N12 | Eskalasi Admin | (`/admin/queues/eskalasi` di Task 04) | **not-implemented** |
| SC-N13 | Kelola Admin & persetujuan | `/admin/admin-requests*`, `GET /admin/admins` | implemented |
| SC-N14 | Legal hold & retensi | `/admin/legal-holds*` | implemented (retensi berjalan di worker) |
| SC-N15 | Konfigurasi berversi | `/admin/config-versions*` | implemented |
| SC-N16 | Pemilih peran aktif | `POST /me/active-role` | implemented |
| SC-N17 | Terima undangan CP | `POST /invitations/{token}/accept` | implemented |
| SC-N18 | Step-up OTP Admin | `POST /auth/step-up/request`, `POST /auth/step-up` | mock-only (WA) |
| SC-N19 | Ganti No. WA | `POST /me/phone-change`, `/me/phone-change/confirm` | mock-only (WA) |
| SC-N20 | Hapus akun | `POST/DELETE /me/deletion-request` | implemented |
| SC-N21 | Audit log & riwayat perubahan | `GET /admin/audit-log`, `GET /admin/change-history/{id}` | implemented |

## 4. Pola yang perlu diikuti FE

1. **Unggah berkas** dua langkah: `POST /files/upload-intents { kind, subjectType, subjectId, contentType, sizeBytes }` → `PUT /files/{fileId}/content` (body mentah, `Content-Type` sesuai). Kirim `fileId` di aksi berikutnya (`photoFileIds`, `proofFileIds`, `attachmentFileIds`).
2. **Status tampilan pengajuan** pakai `displayStep { step, label, tone }` dari backend — jangan menurunkan sendiri dari `status`.
3. **Privasi Donatur**: layar CP tidak akan pernah menerima nama/kontak/alamat Donatur (`donor: { label }` saja). Jangan membuat layar yang mengandalkan data itu.
4. **Anti-enumerasi**: 404 dapat berarti "tidak berhak"; tampilkan "Data tidak ditemukan".
5. **Error validasi**: `details` = `[{ field, message }]` — petakan ke field form.
6. **Rate limit**: 429 + `Retry-After` (detik) pada OTP/login.
7. **Admin**: setelah login, `stepUpRequired: true` → layar OTP step-up; token diganti setelah step-up.

## 5. Gap yang perlu keputusan / desain

- Daftar layar SC-01..SC-27 (lihat §2).
- Desain SC-N12 (eskalasi), SC-N17..SC-N21 belum ada di Figma (Task 04 traceability §4).
- Frame F 2B masih menampilkan login email.
- Penyedia peta/geocoding untuk F 2A-Modal (TI-07).
