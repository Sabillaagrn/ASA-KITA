# Matriks Endpoint API ASA KITA

> **Dihasilkan otomatis** dari `docs/api/openapi.json` oleh `scripts/generate-endpoint-matrix.js` (`npm run openapi:generate`). Jangan diedit manual.
> Prefix semua path: `/api/v1`. Status implementasi berasal dari `x-implementation-status` pada kode (`@ApiDoc`).

Total **128 operasi** — implemented: 125 · partial: 3.

| Modul | Method | Path | Ringkasan | Akses | Status | Sukses | Idempotency-Key | Kebutuhan | Error khusus |
|---|---|---|---|---|---|---|---|---|---|
| 00 Health | GET | `/health` | Health check (liveness + koneksi DB + versi migrasi) | publik | implemented | 200 |  |  | SERVICE_UNAVAILABLE |
| 01 Authentication | POST | `/auth/login` | Login No. WA + kata sandi | publik | implemented | 200 |  | FR-003, FR-137, T-ACC-03 | INVALID_CREDENTIALS, FORBIDDEN, ACCOUNT_LOCKED, RATE_LIMITED |
| 01 Authentication | POST | `/auth/logout` | Logout (cabut sesi ini) | akun | implemented | 204 |  |  |  |
| 01 Authentication | POST | `/auth/otp/resend` | Kirim ulang OTP (≥ 45 detik) | publik | implemented | 202 |  |  | NOT_FOUND, RATE_LIMITED |
| 01 Authentication | POST | `/auth/otp/verify` | Verifikasi OTP registrasi → akun AKTIF + sesi baru | publik | implemented | 200 |  | FR-061, T-ACC-02 | ALREADY_DECIDED, OTP_EXPIRED, OTP_INVALID, ACCOUNT_LOCKED |
| 01 Authentication | POST | `/auth/password-reset/confirm` | Konfirmasi reset sandi dengan OTP; semua sesi dicabut | publik | implemented | 204 |  | FR-004 | OTP_EXPIRED, OTP_INVALID, ACCOUNT_LOCKED |
| 01 Authentication | POST | `/auth/password-reset/request` | Minta OTP reset sandi (respons selalu sama) | publik | implemented | 202 |  | FR-004 | RATE_LIMITED |
| 01 Authentication | POST | `/auth/register` | Registrasi akun (No. WA + sandi), kirim OTP WhatsApp | publik | implemented | 202 |  | FR-002, FR-008, FR-009, FR-061, T-ACC-01 | DUPLICATE, RATE_LIMITED |
| 01 Authentication | POST | `/auth/step-up` | Verifikasi OTP step-up; token sesi DIROTASI (pakai token baru) | akun | implemented | 200 |  | PD-02 | OTP_EXPIRED, OTP_INVALID, ACCOUNT_LOCKED |
| 01 Authentication | POST | `/auth/step-up/request` | Minta OTP step-up (Admin / alih CP Utama) | akun | implemented | 202 |  | PD-02, TD-18 | RATE_LIMITED |
| 02 Account | GET | `/me` | Profil saya, peran, izin efektif | akun | implemented | 200 |  | FR-132, FR-070 |  |
| 02 Account | PATCH | `/me` | Ubah nama, kecamatan, skala teks, email | akun | implemented | 200 |  | FR-070, FR-010 |  |
| 02 Account | POST | `/me/active-role` | Ganti peran aktif sesi (Donatur ⇄ CP) | akun | implemented | 200 |  | FR-132 | FORBIDDEN |
| 02 Account | GET | `/me/consents` | Riwayat persetujuan pemrosesan data | akun | implemented | 200 |  | FR-009 |  |
| 02 Account | POST | `/me/consents` | Setujui versi persetujuan baru | akun | implemented | 204 | ya |  |  |
| 02 Account | DELETE | `/me/deletion-request` | Batalkan permintaan hapus akun | akun | implemented | 204 |  | T-ACC-09 | TRANSITION_NOT_ALLOWED |
| 02 Account | POST | `/me/deletion-request` | Ajukan hapus akun (dijadwalkan TO-09 = 72 jam) | akun (bukan Admin) | implemented | 202 | ya | FR-068, T-ACC-07, BR-28 | FORBIDDEN, ACTIVE_TRANSACTIONS, PRIMARY_CP_TRANSFER_REQUIRED, LEGAL_HOLD_ACTIVE |
| 02 Account | GET | `/me/file-access-history` | Riwayat akses berkas milik saya (tanpa identitas Admin) | akun | implemented | 200 |  | FR-069 |  |
| 02 Account | POST | `/me/phone-change` | Minta ganti No. WA (OTP ke nomor baru) | akun | implemented | 202 | ya | FR-070 | DUPLICATE, RATE_LIMITED |
| 02 Account | POST | `/me/phone-change/confirm` | Konfirmasi ganti No. WA; sesi lain dicabut | akun | implemented | 204 | ya |  | OTP_EXPIRED, OTP_INVALID |
| 02 Master Data | PUT | `/admin/master/catalog-items/{id}` | Tambah/ubah item katalog (jenis tidak dapat diubah bila sudah dipakai) | admin + KELOLA_KONFIGURASI | implemented | 200 | ya | FR-070 | BUSINESS_RULE_VIOLATION |
| 02 Master Data | POST | `/admin/master/courier-services` | Tambah layanan kurir | admin + KELOLA_KONFIGURASI | implemented | 201 | ya | FR-037 |  |
| 02 Master Data | PUT | `/admin/master/courier-services/{id}` | Ubah layanan kurir | admin + KELOLA_KONFIGURASI | implemented | 200 | ya | FR-037 | NOT_FOUND |
| 02 Master Data | GET | `/master/catalog-items` | Katalog item hibah/kebutuhan yang aktif | publik | implemented | 200 |  | FR-070, E3 |  |
| 02 Master Data | GET | `/master/courier-services` | Layanan kurir (untuk rincian Metode 1 / penawaran Metode 2) | login | implemented | 200 |  | FR-034, FR-037 |  |
| 02 Master Data | GET | `/master/districts` | Daftar kecamatan (wilayah pilot ditandai isPilot) | publik | implemented | 200 |  | FR-004, RD-01 |  |
| 02 Master Data | GET | `/master/org-categories` | Kategori organisasi (RD-16) | publik | implemented | 200 |  | FR-080, RD-16 |  |
| 03 Donor | GET | `/donor-profile` | Profil Donatur saya + keputusan verifikasi terakhir | donatur | implemented | 200 |  |  | ROLE_REQUIRED, NOT_FOUND |
| 03 Donor | PATCH | `/donor-profile` | Ubah preferensi anonim / nama tampilan | donatur | implemented | 200 |  | FR-071 |  |
| 03 Donor | POST | `/donor-profile` | Daftar sebagai Donatur (peran aktif sesi → DONATUR) | akun USER tanpa profil Donatur | implemented | 201 | ya | UC-04, T-DON-01, FR-041 | FORBIDDEN, DUPLICATE |
| 03 Donor | POST | `/donor-profile/resubmit` | Kirim ulang verifikasi setelah PERLU_REVISI (unggah KTP bila diminta) | donatur | implemented | 200 | ya | T-DON-04, CK-DON-05 | TRANSITION_NOT_ALLOWED, EVIDENCE_REQUIRED |
| 04 Organization | POST | `/organizations` | Daftarkan organisasi (pendaftar menjadi CP Utama; peran aktif → CP) | akun USER tanpa keanggotaan CP aktif | implemented | 201 | ya | FR-080, FR-089, T-ORG-01 | FORBIDDEN, ALREADY_CP |
| 04 Organization | GET | `/organizations/current` | Organisasi saya, kuota, dokumen, dan daftar CP | cp (termasuk belum terverifikasi) | implemented | 200 |  | FR-118, FR-013 |  |
| 04 Organization | PATCH | `/organizations/current` | Ubah data organisasi (field inti saat TERVERIFIKASI → verifikasi ulang) | cp-utama | implemented | 200 |  | FR-088, T-ORG-07, BR-30 | VERSION_CONFLICT, ADDRESS_LOCKED_ACTIVE_SHIPMENT, TRANSITION_NOT_ALLOWED |
| 04 Organization | POST | `/organizations/current/deactivate` | Nonaktifkan organisasi | cp-utama | implemented | 200 | ya | FR-139, T-ORG-09 | ACTIVE_TRANSACTIONS, TRANSITION_NOT_ALLOWED |
| 04 Organization | POST | `/organizations/current/invitations` | Undang CP Operasional via WhatsApp (berlaku TO-11 = 7 hari) | cp-utama | implemented | 201 | ya | FR-107, T-CP-01 | ALREADY_CP, DUPLICATE |
| 04 Organization | POST | `/organizations/current/members/{membershipId}/deactivate` | Nonaktifkan CP (CP Utama) atau keluar (`me`) | cp-utama, atau CP sendiri | implemented | 200 | ya | FR-108, T-CP-07 | PERMISSION_REQUIRED, NOT_FOUND, PRIMARY_CP_TRANSFER_REQUIRED |
| 04 Organization | PUT | `/organizations/current/members/{membershipId}/permissions` | Atur izin CP Operasional (hanya 3 izin yang dapat didelegasikan) | cp-utama | implemented | 200 |  | FR-118, BR-20, A2 | FORBIDDEN, NOT_FOUND |
| 04 Organization | POST | `/organizations/current/members/me/submit` | CP mengirim KTP + surat penunjukan untuk verifikasi | cp (DIUNDANG/PERLU_REVISI) | implemented | 200 | ya | FR-085, T-CP-03, T-CP-05 | TRANSITION_NOT_ALLOWED, EVIDENCE_REQUIRED |
| 04 Organization | POST | `/organizations/current/primary-transfer` | Alihkan peran CP Utama (wajib OTP step-up ≤ 15 menit) | cp-utama + step-up | implemented | 200 | ya | FR-119, TD-18 | STEP_UP_REQUIRED, NOT_FOUND, BUSINESS_RULE_VIOLATION |
| 04 Organization | POST | `/organizations/current/submit` | Kirim organisasi + berkas CP Utama ke verifikasi | cp-utama | implemented | 200 | ya | FR-084, FR-085, T-ORG-02, T-CP-03 | TRANSITION_NOT_ALLOWED, EVIDENCE_REQUIRED |
| 05 Aid Request (Pengajuan) | GET | `/admin/aid-requests` | Daftar semua pengajuan (Admin) | admin | implemented | 200 |  | FR-025 |  |
| 05 Aid Request (Pengajuan) | GET | `/aid-requests` | Daftar pengajuan organisasi saya (langkah tampilan §7.5, sDisplay) | cp | implemented | 200 |  | FR-017, SKPL §7.5 |  |
| 05 Aid Request (Pengajuan) | POST | `/aid-requests` | Buat pengajuan kebutuhan (kuota aktif per organisasi, filter kata terlarang) | cp:KELOLA_PENGAJUAN; organisasi TERVERIFIKASI | implemented | 201 | ya | FR-087, FR-015, BR-05, T-REQ-01 | FORBIDDEN, QUOTA_EXCEEDED, BLOCKED_WORDS |
| 05 Aid Request (Pengajuan) | GET | `/aid-requests/{id}` | Detail pengajuan (CP organisasi sama atau Admin) | cp (organisasi sama) / admin | implemented | 200 |  | FR-017 | NOT_FOUND |
| 05 Aid Request (Pengajuan) | PUT | `/aid-requests/{id}` | Revisi pengajuan berstatus PERLU_REVISI → DIAJUKAN | cp:KELOLA_PENGAJUAN | implemented | 200 | ya | FR-018, T-REQ-05b | VERSION_CONFLICT, TRANSITION_NOT_ALLOWED, BLOCKED_WORDS |
| 05 Aid Request (Pengajuan) | POST | `/aid-requests/{id}/cancel` | Batalkan pengajuan (matching DICOCOKKAN ikut dibatalkan) | cp:KELOLA_PENGAJUAN | implemented | 200 | ya | FR-019, T-REQ-07, T-MAT-06 | NOT_FOUND, ACTIVE_TRANSACTIONS, TRANSITION_NOT_ALLOWED |
| 05 Aid Request (Pengajuan) | POST | `/aid-requests/preview` | Pratinjau kartu yang dilihat Donatur + skor indikatif (tidak menyimpan) | cp:KELOLA_PENGAJUAN | implemented | 200 |  | FR-016 | BLOCKED_WORDS |
| 05 Contact Person | POST | `/admin/organizations/{id}/primary-transfer` | Admin mengalihkan CP Utama bila CP Utama tidak aktif | admin + step-up +BR-29 | implemented | 200 | ya | FR-119 | CONFLICT_OF_INTEREST, TRANSITION_NOT_ALLOWED, BUSINESS_RULE_VIOLATION |
| 05 Contact Person | POST | `/invitations/{token}/accept` | Terima undangan CP (No. WA akun harus sama dengan undangan) | akun | implemented | 200 | ya | FR-107, SC-N17 | FORBIDDEN, NOT_FOUND, ALREADY_CP, INVITATION_EXPIRED |
| 06 Donation (Hibah) | GET | `/donations` | Hibah saya | donatur | implemented | 200 |  | FR-023 |  |
| 06 Donation (Hibah) | POST | `/donations` | Daftarkan hibah barang/makanan (alamat jemput dienkripsi) | donatur TERVERIFIKASI | implemented | 201 | ya | FR-020, FR-021, FR-022, T-ITM-01 | FORBIDDEN |
| 06 Donation (Hibah) | GET | `/donations/{id}` | Detail hibah (pemilik atau Admin) | donatur pemilik / admin | implemented | 200 |  | FR-023 | NOT_FOUND |
| 06 Donation (Hibah) | PUT | `/donations/{id}` | Ubah hibah (field inti saat TERVERIFIKASI → verifikasi ulang; DALAM_PROSES terkunci) | donatur pemilik | implemented | 200 | ya | FR-024, PD-07, TD-26, T-ITM-03 | FIELDS_LOCKED, VERSION_CONFLICT, TRANSITION_NOT_ALLOWED |
| 06 Donation (Hibah) | POST | `/donations/{id}/withdraw` | Tarik hibah | donatur pemilik | implemented | 200 | ya | FR-024, T-ITM-07 | NOT_FOUND, ACTIVE_TRANSACTIONS, TRANSITION_NOT_ALLOWED |
| 07 Documents & files | PUT | `/files/{id}/content` | Unggah isi berkas (biner ≤ 5 MB) | akun (pemilik berkas) | implemented | 200 |  |  | NOT_FOUND, TRANSITION_NOT_ALLOWED, PAYLOAD_TOO_LARGE, UNSUPPORTED_MEDIA_TYPE |
| 07 Documents & files | GET | `/files/{id}/view-url` | URL lihat sementara (5 menit, TO-12); setiap akses diaudit | pemilik / admin:AKSES_DOKUMEN (TINGGI) / admin (SEDANG) / cp terkait (bukti kirim/terima) | partial | 200 |  | FR-026, FR-072, BR-26, TO-12 | PERMISSION_REQUIRED, NOT_FOUND |
| 07 Documents & files | GET | `/files/blob/{token}` | Isi berkas via URL bertanda tangan (inline, no-store) | publik (token sementara) | implemented | 200 |  |  | NOT_FOUND, URL_EXPIRED |
| 07 Documents & files | POST | `/files/upload-intents` | Minta slot unggah berkas | akun (pemilik subjek) | implemented | 201 | ya | FR-026, FR-084, FR-085, FR-115 | FORBIDDEN, PERMISSION_REQUIRED, NOT_FOUND |
| 07 Scoring & Matching | POST | `/admin/candidate-runs` | Hitung kandidat: filter E1–E8 dulu, lalu skor & peringkat deterministik (snapshot per pengajuan) | admin | implemented | 201 | ya | FR-031, FR-121, SKPL §8 | NOT_FOUND, TRANSITION_NOT_ALLOWED |
| 07 Scoring & Matching | GET | `/admin/candidate-runs/{id}` | Lihat hasil kandidat tersimpan + penjelasan | admin | implemented | 200 |  | FR-121 | NOT_FOUND |
| 07 Scoring & Matching | GET | `/admin/config-versions` | Daftar versi konfigurasi bisnis | admin + KELOLA_KONFIGURASI | implemented | 200 |  | FR-060 |  |
| 07 Scoring & Matching | POST | `/admin/config-versions` | Buat versi konfigurasi baru (belum aktif) | admin + KELOLA_KONFIGURASI | implemented | 201 | ya | FR-060, TD-27 | BUSINESS_RULE_VIOLATION |
| 07 Scoring & Matching | POST | `/admin/config-versions/{id}/activate` | Aktifkan versi konfigurasi (Admin berbeda dari pembuat) | admin + KELOLA_KONFIGURASI + step-up | implemented | 200 | ya | FR-060, TD-27 | FORBIDDEN, STEP_UP_REQUIRED, NOT_FOUND, ALREADY_DECIDED |
| 07 Scoring & Matching | GET | `/admin/match-queue` | Antrean hibah TERVERIFIKASI untuk dicocokkan (makanan & kedaluwarsa terdekat dulu) | admin | implemented | 200 |  | FR-032 |  |
| 07 Scoring & Matching | POST | `/admin/matches` | Buat matching dari hasil kandidat (≤ 15 menit), CK-MAT wajib lolos | admin (tanpa konflik kepentingan) | implemented | 201 | ya | FR-066, FR-103, FR-111, T-MAT-01, T-REQ-05, T-ITM-05, I-1 | CONFLICT_OF_INTEREST, ACTIVE_MATCH_EXISTS, VERSION_CONFLICT, CANDIDATE_RUN_STALE, CHECKLIST_INCOMPLETE, BUSINESS_RULE_VIOLATION |
| 07 Scoring & Matching | POST | `/admin/matches/{id}/cancel` | Batalkan matching DICOCOKKAN (hibah & pengajuan kembali TERVERIFIKASI) | admin | implemented | 200 | ya | T-MAT-06 | NOT_FOUND, TRANSITION_NOT_ALLOWED |
| 07 Scoring & Matching | POST | `/admin/score-replays` | Hitung ulang skor dari snapshot (bukti reproduksibilitas, tanpa mengubah data) | admin | implemented | 200 |  | FR-121, NFR-029 | NOT_FOUND |
| 07 Scoring & Matching | GET | `/donor/matches` | Matching untuk hibah saya (penerima tampil sebagai kategori + kecamatan) | donatur | implemented | 200 |  | FR-035, SKPL §9.3 |  |
| 07 Scoring & Matching | POST | `/donor/matches/{id}/approve` | Setujui matching dan pilih metode kirim (membuat pengiriman MENUNGGU_RINCIAN) | donatur pemilik | implemented | 200 | ya | FR-036, T-MAT-02, T-SHP-01 | NOT_FOUND, ALREADY_DECIDED, DEADLINE_PASSED |
| 07 Scoring & Matching | POST | `/donor/matches/{id}/reject` | Tolak matching (hibah & pengajuan dilepas; evaluasi bias) | donatur pemilik | implemented | 200 | ya | FR-037, T-MAT-03, T-REQ-06, T-ITM-06 | NOT_FOUND, ALREADY_DECIDED |
| 08 Admin — Verifikasi & Moderasi | POST | `/admin/aid-requests/{id}/calibration` | Kalibrasi urgensi / jumlah rentan terverifikasi (snapshot ulang bila TERVERIFIKASI) | admin | implemented | 200 | ya | FR-110, BR-30 | TRANSITION_NOT_ALLOWED, VERSION_CONFLICT |
| 08 Admin — Verifikasi & Moderasi | GET | `/admin/duplicates` | Kandidat duplikat organisasi (pg_trgm + kecamatan) | admin | implemented | 200 |  | FR-086 |  |
| 08 Admin — Verifikasi & Moderasi | POST | `/admin/field-visits` | Catat kunjungan lapangan (luring) | admin | implemented | 201 | ya | FR-087 |  |
| 08 Admin — Verifikasi & Moderasi | POST | `/admin/flags` | Pasang tanda (DICURIGAI membatalkan matching yang belum disetujui) | admin | implemented | 201 | ya | FR-106, FR-122 | DUPLICATE |
| 08 Admin — Verifikasi & Moderasi | DELETE | `/admin/flags/{id}` | Cabut tanda | admin | implemented | 204 |  | FR-106 | NOT_FOUND |
| 08 Admin — Verifikasi & Moderasi | GET | `/admin/queues/{type}` | Antrean verifikasi per jenis (urut terlama; penanda SLA TO-07) | admin | implemented | 200 |  | FR-025, FR-026, TO-07 |  |
| 08 Admin — Verifikasi & Moderasi | POST | `/admin/reinstatements` | Pulihkan Donatur atau Organisasi yang ditangguhkan | admin | implemented | 200 | ya | FR-133, T-DON-08, T-ORG-08b | CONFLICT_OF_INTEREST, TRANSITION_NOT_ALLOWED |
| 08 Admin — Verifikasi & Moderasi | GET | `/admin/subjects/{type}/{id}` | Panel subjek verifikasi: data, berkas (metadata), daftar periksa, riwayat | admin | implemented | 200 |  | FR-026, FR-027, FR-127, BR-34 | CONFLICT_OF_INTEREST, NOT_FOUND |
| 08 Admin — Verifikasi & Moderasi | PUT | `/admin/subjects/{type}/{id}/checklist` | Catat hasil butir daftar periksa (append-only; hasil terakhir yang berlaku) | admin | implemented | 200 |  | FR-027, BR-19 | CONFLICT_OF_INTEREST |
| 08 Admin — Verifikasi & Moderasi | POST | `/admin/subjects/{type}/{id}/decision` | Putuskan verifikasi: TERVERIFIKASI / PERLU_REVISI / DITOLAK | admin | implemented | 200 | ya | FR-028, FR-029, BR-19, BR-29, T-DON-02..05, T-ORG-03..05, T-CP-04..06, T-REQ-02..04, T-ITM-02..04 | CONFLICT_OF_INTEREST, TRANSITION_NOT_ALLOWED, VERSION_CONFLICT, CHECKLIST_INCOMPLETE, PRIMARY_CP_NOT_VERIFIED |
| 08 Admin — Verifikasi & Moderasi | POST | `/admin/subjects/DONATUR/{id}/request-ktp` | Minta KTP Donatur (CK-DON-05 terpicu) → PERLU_REVISI | admin | implemented | 200 | ya | FR-007, CK-DON-05, T-DON-03 | NOT_FOUND, TRANSITION_NOT_ALLOWED |
| 08 Admin — Verifikasi & Moderasi | POST | `/admin/suspensions` | Tangguhkan Donatur atau Organisasi | admin | implemented | 200 | ya | FR-133, T-DON-07, T-DON-08, T-ORG-08 | CONFLICT_OF_INTEREST, TRANSITION_NOT_ALLOWED |
| 09 Shipping (Pengiriman) | POST | `/admin/shipments/{id}/booking` | Catat pemesanan kurir oleh ASA KITA (biaya aktual > disetujui → persetujuan ulang) | admin (tanpa konflik) | implemented | 200 | ya | FR-124, T-SHP-06, T-SHP-07, T-QUO-05 | TRANSITION_NOT_ALLOWED, BUSINESS_RULE_VIOLATION |
| 09 Shipping (Pengiriman) | POST | `/admin/shipments/{id}/booking-cancel` | Kurir gagal jemput → kembali SIAP_DIKIRIM untuk pesan ulang | admin | implemented | 200 | ya | T-SHP-12b | TRANSITION_NOT_ALLOWED |
| 09 Shipping (Pengiriman) | POST | `/admin/shipments/{id}/complete` | Selesaikan pengiriman (CK-SHP-05) + pemenuhan pengajuan & hibah | admin (tanpa konflik) | implemented | 200 | ya | FR-046, T-SHP-14, T-MAT-05, T-REQ-08, T-ITM-09 | CONFLICT_OF_INTEREST, TRANSITION_NOT_ALLOWED, CHECKLIST_INCOMPLETE |
| 09 Shipping (Pengiriman) | POST | `/admin/shipments/{id}/fail` | Tandai pengiriman gagal | admin | implemented | 200 | ya | T-SHP-12, T-ITM-10 | TRANSITION_NOT_ALLOWED |
| 09 Shipping (Pengiriman) | PUT | `/admin/shipments/{id}/method2-details` | Rincian Metode 2 (ASA KITA mengatur, ongkir dibayar organisasi) | admin (tanpa konflik) | implemented | 200 | ya | FR-092, T-SHP-03, T-SHP-03b, T-QUO-01 | CONFLICT_OF_INTEREST, TRANSITION_NOT_ALLOWED |
| 09 Shipping (Pengiriman) | POST | `/admin/shipments/{id}/reupload-request` | Minta unggah ulang bukti kirim/terima | admin | implemented | 200 | ya | FR-048 | NOT_FOUND |
| 09 Shipping (Pengiriman) | POST | `/donor/shipments/{id}/method-change` | Ganti metode kirim sebelum rincian disetujui (penawaran aktif dibatalkan) | donatur pemilik | implemented | 200 | ya | FR-125, T-QUO-06 | TRANSITION_NOT_ALLOWED |
| 09 Shipping (Pengiriman) | PUT | `/donor/shipments/{id}/method1-details` | Rincian Metode 1 (Donatur mengirim) | donatur pemilik | implemented | 200 | ya | FR-091, FR-093, T-SHP-02a, T-SHP-02b, T-QUO-01 | TRANSITION_NOT_ALLOWED, FEE_DECLARATION_REQUIRED |
| 09 Shipping (Pengiriman) | GET | `/shipments/{id}` | Detail pengiriman — proyeksi per audiens (Donatur / CP / Admin) | donatur pemilik / cp organisasi terkait / admin | implemented | 200 |  | FR-136, SKPL §9.3, SKPL §7.5 | NOT_FOUND |
| 09 Shipping (Pengiriman) | POST | `/shipments/{id}/cancel` | Batalkan pengiriman sebelum dikirim (BARANG_TIDAK_TERSEDIA → hibah DITARIK) | admin / donatur pemilik sebelum KURIR_DIPESAN | implemented | 200 | ya | FR-126, T-SHP-11, T-MAT-07, T-REQ-06, T-ITM-06, T-ITM-07 | FORBIDDEN, ALREADY_DISPATCHED, TRANSITION_NOT_ALLOWED |
| 09 Shipping (Pengiriman) | POST | `/shipments/{id}/dispatch` | Tandai dikirim (bukti kirim wajib; CK-SHP-01..04 dinilai otomatis) | donatur pemilik (M1 dari SIAP_DIKIRIM, M2 dari KURIR_DIPESAN) / admin (M2) | implemented | 200 | ya | FR-043, FR-097, T-SHP-10, I-3 | TRANSITION_NOT_ALLOWED, CHECKLIST_INCOMPLETE, BUSINESS_RULE_VIOLATION, SHIPMENT_ON_HOLD |
| 09 Shipping (Pengiriman) | POST | `/shipments/{id}/fee-revision` | Revisi ongkir naik sebelum dikirim (Donatur M1 / Admin M2) → persetujuan ulang CP | donatur pemilik (M1) / admin (M2) | implemented | 200 | ya | FR-095, T-SHP-07, T-QUO-05, T-QUO-01 | FORBIDDEN, TRANSITION_NOT_ALLOWED |
| 09 Shipping (Pengiriman) | POST | `/shipments/{id}/org-booking` | Organisasi memesan kurir sendiri (hanya bila penawaran disetujui = BAYAR_DI_TUJUAN) | cp:SETUJUI_ONGKIR | implemented | 200 | ya | FR-124 | FORBIDDEN, TRANSITION_NOT_ALLOWED |
| 09 Shipping (Pengiriman) | PUT | `/shipments/{id}/payment-status` | Laporkan status bayar ongkir (lebih bayar → laporan SELISIH_ONGKIR otomatis) | cp:KELOLA_PENERIMAAN | implemented | 200 | ya | FR-096, FR-134 | TRANSITION_NOT_ALLOWED |
| 09 Shipping (Pengiriman) | POST | `/shipments/{id}/quotes/{quoteId}/approve` | Setujui ongkir (keputusan pertama berlaku) | cp:SETUJUI_ONGKIR | implemented | 200 | ya | FR-094, T-QUO-02, T-SHP-04, T-SHP-08, I-3 | ALREADY_DECIDED, VERSION_CONFLICT, TRANSITION_NOT_ALLOWED, DEADLINE_PASSED |
| 09 Shipping (Pengiriman) | POST | `/shipments/{id}/quotes/{quoteId}/reject` | Tolak ongkir (pengiriman kembali MENUNGGU_RINCIAN) | cp:SETUJUI_ONGKIR | implemented | 200 | ya | FR-094, T-QUO-03, T-SHP-05, T-SHP-09 | ALREADY_DECIDED, DEADLINE_PASSED |
| 09 Shipping (Pengiriman) | POST | `/shipments/{id}/receipt` | Konfirmasi terima (1–3 foto bukti, jumlah diterima ≤ alokasi) | cp:KELOLA_PENERIMAAN | implemented | 201 | ya | FR-045, T-SHP-13 | TRANSITION_NOT_ALLOWED |
| 11 Banding & Laporan | GET | `/admin/appeals` | Antrean banding (terlama dulu) | admin | implemented | 200 |  | FR-025, FR-074 |  |
| 11 Banding & Laporan | POST | `/admin/appeals/{id}/claim` | Ambil banding untuk ditinjau | admin, bukan pemutus awal, +BR-29 | implemented | 200 | ya | T-APL-02, BR-16, BR-29 | CONFLICT_OF_INTEREST, NOT_FOUND, ALREADY_DECIDED, TRANSITION_NOT_ALLOWED |
| 11 Banding & Laporan | POST | `/admin/appeals/{id}/decision` | Putus banding | admin peninjau | implemented | 200 | ya | T-APL-03, FR-014 | FORBIDDEN, NOT_FOUND, ALREADY_DECIDED, TRANSITION_NOT_ALLOWED, VERSION_CONFLICT |
| 11 Banding & Laporan | GET | `/admin/reports` | Antrean laporan (default TERBUKA, terlama dulu) | admin | implemented | 200 |  | FR-049, FR-051, FR-134 |  |
| 11 Banding & Laporan | POST | `/admin/reports/{id}/resolve` | Tindak lanjuti laporan | admin, +BR-29 | implemented | 200 | ya | FR-049, FR-051, T-RPT-01, T-SHP-12, T-SHP-13 | CONFLICT_OF_INTEREST, NOT_FOUND, ALREADY_DECIDED, TRANSITION_NOT_ALLOWED, EVIDENCE_REQUIRED |
| 11 Banding & Laporan | GET | `/appeals` | Banding yang saya ajukan | akun | implemented | 200 |  | FR-050 |  |
| 11 Banding & Laporan | POST | `/appeals` | Ajukan banding (satu per keputusan, ≤ 30 hari) | donatur / cp (lihat deskripsi) | implemented | 201 | ya | FR-050, FR-014, FR-074, T-APL-01 | PERMISSION_REQUIRED, FORBIDDEN, NOT_FOUND, APPEAL_EXISTS, DUPLICATE, DEADLINE_PASSED, BUSINESS_RULE_VIOLATION |
| 11 Banding & Laporan | POST | `/reports` | Laporkan kendala pengiriman atau penyalahgunaan | akun (kendala: cp:KELOLA_PENERIMAAN) | implemented | 201 | ya | FR-049, FR-051, T-RPT-01 | PERMISSION_REQUIRED, FORBIDDEN, NOT_FOUND, DUPLICATE, TRANSITION_NOT_ALLOWED |
| 12 Notifikasi | GET | `/notifications` | Notifikasi dalam aplikasi milik saya (terbaru dulu) | akun | implemented | 200 |  | FR-019 |  |
| 12 Notifikasi | POST | `/notifications/{id}/read` | Tandai notifikasi dibaca (idempoten) | akun (hanya milik sendiri) | implemented | 200 | ya | FR-019 | NOT_FOUND |
| 13 Audit & Privasi (Admin) | POST | `/admin/audit-integrity-checks` | Periksa integritas rantai hash audit sesuai permintaan | admin | partial | 200 | ya | FR-073 |  |
| 13 Audit & Privasi (Admin) | GET | `/admin/audit-log` | Audit log (pseudonim), terbaru dulu | admin | implemented | 200 |  | FR-073, BR-27 | PERMISSION_REQUIRED, STEP_UP_REQUIRED |
| 13 Audit & Privasi (Admin) | GET | `/admin/change-history/{id}` | Nilai lama/baru & alasan dari riwayat perubahan | admin:LIHAT_RIWAYAT_PERUBAHAN | implemented | 200 |  | FR-017, BR-27 | PERMISSION_REQUIRED, NOT_FOUND |
| 13 Audit & Privasi (Admin) | GET | `/admin/donors/{id}/identity` | Identitas Donatur (termasuk anonim) di luar tugas antrean | admin:AKSES_IDENTITAS_DONATUR + step-up, +BR-29 | implemented | 200 |  | FR-136, A5, BR-29 | PERMISSION_REQUIRED, STEP_UP_REQUIRED, CONFLICT_OF_INTEREST, NOT_FOUND |
| 13 Audit & Privasi (Admin) | GET | `/admin/legal-holds` | Daftar legal hold (urut tanggal tinjau); `reviewOverdue` menandai yang melewati tanggal tinjau | admin:LEGAL_HOLD | implemented | 200 |  | FR-128 | PERMISSION_REQUIRED |
| 13 Audit & Privasi (Admin) | POST | `/admin/legal-holds` | Tempatkan legal hold pada subjek | admin:LEGAL_HOLD + step-up | implemented | 201 | ya | FR-128, BR-28 | PERMISSION_REQUIRED, STEP_UP_REQUIRED, NOT_FOUND |
| 13 Audit & Privasi (Admin) | POST | `/admin/legal-holds/{id}/release` | Cabut legal hold | admin:LEGAL_HOLD + step-up | implemented | 200 | ya | FR-128 | PERMISSION_REQUIRED, STEP_UP_REQUIRED, NOT_FOUND, ALREADY_DECIDED, VERSION_CONFLICT |
| 14 Dasbor & KPI | GET | `/admin/kpis` | KPI Admin: antrean per jenis, melewati SLA, makanan mendekati batas, tanda bias, median waktu verifikasi | admin | implemented | 200 |  | FR-030 |  |
| 14 Dasbor & KPI | GET | `/admin/search` | Pencarian ID tepat | admin | implemented | 200 |  | FR-077 | NOT_FOUND |
| 14 Dasbor & KPI | GET | `/public/metrics` | Dasbor publik: penyaluran SELESAI, per kategori, per kecamatan, rasio tepat sasaran, median waktu ke matching | publik | partial | 200 |  | FR-055, RD-19 |  |
| 19 Admin governance | GET | `/admin/admin-requests` | Daftar permintaan Admin/izin | admin:KELOLA_ADMIN | implemented | 200 |  |  |  |
| 19 Admin governance | POST | `/admin/admin-requests` | Ajukan Admin baru / beri izin / cabut izin / nonaktifkan Admin | admin:KELOLA_ADMIN + step-up | implemented | 201 | ya | FR-131, T-ADM-01 | FORBIDDEN, STEP_UP_REQUIRED, PERMISSION_REQUIRED, NOT_FOUND |
| 19 Admin governance | POST | `/admin/admin-requests/{id}/approve` | Setujui permintaan (Admin berbeda dari pengaju) | admin:KELOLA_ADMIN + step-up | implemented | 200 | ya | T-ADM-02 | FORBIDDEN, CONFLICT_OF_INTEREST, ALREADY_DECIDED, MIN_ADMINS_REQUIRED, DEADLINE_PASSED |
| 19 Admin governance | POST | `/admin/admin-requests/{id}/reject` | Tolak permintaan | admin:KELOLA_ADMIN + step-up | implemented | 200 | ya |  | FORBIDDEN, ALREADY_DECIDED |
| 19 Admin governance | GET | `/admin/admins` | Daftar Admin & izin khusus | admin | implemented | 200 |  | FR-131 |  |
| 19 Admin governance | POST | `/admin/admins/{id}/permissions/{perm}/revoke-now` | Cabut izin Admin langsung (mengurangi hak) | admin:KELOLA_ADMIN + step-up | implemented | 200 | ya |  | NOT_FOUND, MIN_ADMINS_REQUIRED |
| 19 Admin governance | POST | `/admin/conflict-declarations` | Deklarasi keterkaitan (konflik kepentingan BR-29) | admin | implemented | 201 | ya | BR-29 |  |
| 19 Admin governance | POST | `/auth/admin-activation` | Aktivasi akun Admin baru: OTP ke No. WA Admin + tetapkan sandi | publik | implemented | 204 |  | PD-03, TD-21 | OTP_EXPIRED, OTP_INVALID |
