# Task 04 — Kontrak API ASA KITA (rancangan)

| Item | Nilai |
|---|---|
| Versi | 0.1 (rancangan, belum final) |
| Gaya | REST JSON over HTTPS, prefiks `/api/v1` (NFR-018) |
| Dasar | SKPL v0.2 §4 (FR), §5 (UC), §6 (RBAC), §7 (transisi), §9.3 (visibilitas) |
| Catatan | Spesifikasi OpenAPI final dihasilkan saat implementasi dari rancangan ini |

---

## 1. Konvensi umum

| Hal | Aturan |
|---|---|
| Autentikasi | Cookie sesi `HttpOnly` + header `X-CSRF-Token` untuk PWA; `Authorization: Bearer <session_token>` untuk klien non-browser (token opaque, lihat keamanan §2.3) |
| Peran aktif | Ditentukan oleh sesi (`POST /me/active-role`); endpoint CP selalu memakai keanggotaan aktif sesi, tidak menerima `organizationId` bebas dari klien untuk tindakan tulis |
| Idempotensi | Header `Idempotency-Key` (UUID) **wajib** untuk semua `POST` yang membuat objek atau melakukan transisi; respons pertama disimpan 24 jam (NFR-026) |
| Konkurensi | Body transisi menyertakan `version` objek; bila tidak sama → `409 VERSION_CONFLICT` |
| Waktu | ISO-8601 UTC (`2026-12-14T08:00:00Z`) |
| Uang | Integer rupiah (`"amount": 15000`) |
| Skor | String desimal (`"sStored": "90.7"`), bukan float (NFR-029) |
| Paginasi | `?cursor=&limit=` (maks 50); respons `{ "items": [...], "nextCursor": "..." }` |
| Bahasa pesan | Bahasa Indonesia santun (NFR-021); `code` stabil dalam bahasa Inggris |

### 1.1 Format error

```json
{
  "error": {
    "code": "TRANSITION_NOT_ALLOWED",
    "message": "Pengiriman tidak dapat ditandai dikirim karena ongkir belum disetujui.",
    "details": { "currentStatus": "MENUNGGU_PERSETUJUAN_ONGKIR", "transition": "T-SHP-10" },
    "requestId": "01J…"
  }
}
```

| HTTP | code umum | Kapan |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Field tidak valid (detail per field) |
| 401 | `UNAUTHENTICATED`, `SESSION_EXPIRED` | Token tidak ada/kedaluwarsa |
| 403 | `FORBIDDEN`, `PERMISSION_REQUIRED`, `CONFLICT_OF_INTEREST`, `STEP_UP_REQUIRED` | Tidak berwenang |
| 404 | `NOT_FOUND` | Objek tidak ada **atau** tidak boleh diketahui keberadaannya oleh pemanggil (mencegah enumerasi) |
| 409 | `VERSION_CONFLICT`, `TRANSITION_NOT_ALLOWED`, `ALREADY_DECIDED`, `ACTIVE_MATCH_EXISTS`, `QUOTA_EXCEEDED`, `DUPLICATE` | Konflik state |
| 410 | `URL_EXPIRED`, `OTP_EXPIRED` | Kedaluwarsa |
| 422 | `CHECKLIST_INCOMPLETE`, `BUSINESS_RULE_VIOLATION` | Aturan bisnis gagal |
| 423 | `ACCOUNT_LOCKED`, `LEGAL_HOLD_ACTIVE` | Terkunci |
| 429 | `RATE_LIMITED` | Batas laju (header `Retry-After`) |

### 1.2 Notasi otorisasi

| Notasi | Arti |
|---|---|
| `publik` | Tanpa login |
| `akun` | Login, status AKTIF |
| `donatur` | Peran aktif DONATUR; `donatur✓` = verifikasi Donatur TERVERIFIKASI |
| `cp` | Peran aktif CP, keanggotaan TERVERIFIKASI (CP Utama atau Operasional) |
| `cp:IZIN` | CP Utama, atau CP Operasional yang memiliki `IZIN` |
| `cp-utama` | Hanya CP Utama (hak tidak dapat didelegasikan) |
| `admin` | Admin AKTIF (izin dasar) |
| `admin:IZIN` | Admin dengan izin khusus |
| `pemilik` | Pemilik objek (Donatur pemilik hibah; CP organisasi pemilik pengajuan) |
| `+BR-29` | Ditolak bila Admin terkait objek (konflik kepentingan) |

Setiap endpoint dievaluasi oleh **policy di backend** pada setiap permintaan (NFR-003, NFR-030).

---

## 2. Daftar endpoint per modul

Kolom **Efek**: transisi SKPL dan event audit. "Lihat §3" = contoh detail tersedia.

### 2.1 `identity` (M01, M16)

| Method & URL | Tujuan | Otorisasi | Input & validasi | Respons | Error khas | Efek |
|---|---|---|---|---|---|---|
| POST `/auth/register` | Registrasi (FR-002) | publik | `name` 2–100; `phone` E.164 ID (+62); `districtId` ada di referensi; `password` ≥ 8, tidak di daftar sandi umum; `ageConfirmed=true`; `consentVersion` = versi aktif; `email` opsional | 202 `{ "otpChallengeId" }` | 409 `DUPLICATE` (pesan umum, tanpa membocorkan pemilik), 429 | T-ACC-01, ACCOUNT_CREATED; OTP dikirim |
| POST `/auth/otp/verify` | Verifikasi OTP (FR-061) | publik | `otpChallengeId`, `code` 4 digit | 200 sesi baru (bila registrasi) | 400, 410 `OTP_EXPIRED`, 423 setelah 5 salah | T-ACC-02 |
| POST `/auth/otp/resend` | Kirim ulang | publik | ≥ 45 detik sejak terakhir | 202 | 429 | — |
| POST `/auth/login` | Login No. WA + sandi (FR-003) | publik | `phone`, `password` | 200 `{ token, expiresAt, roles[], activeRole }` (Admin: `stepUpRequired`) | 401 pesan umum, 423 `ACCOUNT_LOCKED` | LOGIN_SUCCESS/LOGIN_FAILED; T-ACC-03 pada gagal ke-5 |
| POST `/auth/logout` | Logout | akun | — | 204 | — | Sesi dicabut |
| POST `/auth/password-reset/request` | Reset sandi (FR-004) | publik | `phone` | 202 selalu (tidak membocorkan keberadaan akun) | 429 | OTP |
| POST `/auth/password-reset/confirm` | — | publik | `otpChallengeId`, `code`, `newPassword` | 204 | 410, 400 | Semua sesi dicabut |
| POST `/auth/step-up` | OTP tambahan untuk Admin (PD-02) | admin | `otpChallengeId`, `code` | 200 | 410, 423 | `step_up_at` |
| GET `/me` | Profil, peran, izin efektif | akun | — | 200 (tanpa data orang lain) | — | — |
| POST `/me/active-role` | Ganti peran aktif (FR-132) | akun | `role` ∈ peran yang dimiliki | 200 | 403 | — |
| PATCH `/me` | Ubah nama, kecamatan, preferensi teks (FR-070, FR-010) | akun | validasi field | 200 | 400 | change_history |
| POST `/me/phone-change` + `/confirm` | Ganti No. WA via OTP ke nomor baru (FR-070) | akun | `newPhone`; OTP | 204 | 409 | Semua sesi lain dicabut |
| GET `/me/consents` | Lihat consent (FR-009) | akun | — | 200 | — | — |
| POST `/me/consents` | Setujui versi baru | akun | `version` | 204 | — | CONSENT_ACCEPTED |
| GET `/me/file-access-history` | Riwayat akses berkas milik sendiri (FR-069) | akun | cursor | 200 `[{ at, accessorRole: "Admin", purposeCategory }]` tanpa identitas Admin | — | — |
| POST `/me/deletion-request` | Hapus akun (FR-068) | akun (bukan Admin) | `confirmPhrase` | 202 `{ scheduledFor }` | 409 `ACTIVE_TRANSACTIONS` (daftar jenis), 409 `PRIMARY_CP_TRANSFER_REQUIRED`, 423 `LEGAL_HOLD_ACTIVE` | T-ACC-07 |
| DELETE `/me/deletion-request` | Batalkan | akun | — | 204 | 409 bila sudah diproses | T-ACC-09 |
| POST `/me/push-subscriptions` | Daftarkan Web Push | akun | endpoint + keys | 201 | — | — |

### 2.2 `donor` (M01/M05, A5)

| Method & URL | Tujuan | Otorisasi | Input & validasi | Respons | Error | Efek |
|---|---|---|---|---|---|---|
| POST `/donor-profile` | Daftar sebagai Donatur (UC-04) | akun USER tanpa profil | `displayName?`, `isAnonymous` | 201 | 409 sudah ada; 403 akun Admin | T-DON-01 |
| PATCH `/donor-profile` | Ubah preferensi anonim/notifikasi (FR-071) | donatur | `isAnonymous`, `displayName` | 200 | — | change_history; tidak memengaruhi matching yang sudah disetujui |
| POST `/donor-profile/resubmit` | Kirim ulang setelah revisi | donatur | data + KTP bila diminta | 200 | 409 | T-DON-04 |

### 2.3 `organization` (M02)

| Method & URL | Tujuan | Otorisasi | Input & validasi | Respons | Error | Efek |
|---|---|---|---|---|---|---|
| POST `/organizations` | Daftar organisasi (FR-080) | akun USER tanpa keanggotaan aktif | nama 3–150; `categoryCode` aktif (+`categoryOther` bila LAINNYA); alamat 10–300; `districtId`; `lat/lng` di dalam wilayah uji coba; deskripsi ≤ 1000 | 201 `{ organizationId, membershipId }` | 409 `ALREADY_CP` | T-ORG-01; pendaftar CP Utama; job duplikat |
| PATCH `/organizations/current` | Ubah data organisasi (FR-088) | cp-utama | field organisasi + `version` | 200 `{ status }` | 409 `ADDRESS_LOCKED_ACTIVE_SHIPMENT`, 409 version | Bila TERVERIFIKASI & field inti berubah → T-ORG-07; matching DICOCOKKAN dibatalkan |
| POST `/organizations/current/submit` | Kirim ke verifikasi | cp-utama | Bukti FR-084 ≥ 1, berkas CP Utama lengkap | 200 | 422 `EVIDENCE_REQUIRED` | T-ORG-02, T-CP-03 |
| GET `/organizations/current` | Info organisasi & daftar CP (nama, peran, status, izin) | cp | — | 200 (No. WA CP lain **tidak** ditampilkan kecuali ke CP Utama — TD-25) | — | — |
| POST `/organizations/current/deactivate` | Nonaktifkan organisasi (FR-139) | cp-utama | `reasonCode` | 200 | 409 transaksi aktif | T-ORG-09 |
| POST `/organizations/current/invitations` | Undang CP Operasional (FR-107) | cp-utama | `phone`, `positionTitle?` | 201 | 409 nomor sudah CP aktif | T-CP-01; WA undangan |
| POST `/invitations/{token}/accept` | Terima undangan | akun (No. WA sesuai undangan) | token; berkas FR-085 | 200 | 410 kedaluwarsa, 403 nomor tidak cocok | T-CP-03 |
| PUT `/organizations/current/members/{membershipId}/permissions` | Atur izin (FR-118) | cp-utama | `permissions[]` ⊆ {KELOLA_PENGAJUAN, KELOLA_PENERIMAAN, SETUJUI_ONGKIR}; target OPERATIONAL di organisasi yang sama | 200 | 403 target PRIMARY, 400 izin tidak dikenal | CP_PERMISSION_CHANGED; sesi target dievaluasi ulang pada permintaan berikutnya |
| POST `/organizations/current/members/{membershipId}/deactivate` | Nonaktifkan CP (FR-108) | cp-utama, atau CP sendiri (keluar) | `reasonCode` | 200 | 409 `PRIMARY_CP_TRANSFER_REQUIRED` | T-CP-07 |
| POST `/organizations/current/primary-transfer` | Alih CP Utama (FR-119) | cp-utama | `targetMembershipId` TERVERIFIKASI di organisasi yang sama; OTP step-up CP Utama | 200 | 422 target tidak memenuhi | CP_PRIMARY_TRANSFERRED; izin lama target dihapus (CP Utama tidak butuh izin) |
| POST `/admin/organizations/{id}/primary-transfer` | Admin mengalihkan bila CP Utama NONAKTIF | admin +BR-29 | `targetMembershipId`, `reason` | 200 | 409 CP Utama masih aktif | CP_PRIMARY_TRANSFERRED |

### 2.4 `files` (M12)

| Method & URL | Tujuan | Otorisasi | Input & validasi | Respons | Error | Efek |
|---|---|---|---|---|---|---|
| POST `/files/upload-intents` | Minta slot unggah | akun | `kind`, `subjectType`, `subjectId` (harus milik pemanggil), `contentType` ∈ {jpeg, png, pdf}, `sizeBytes` ≤ 5 MB | 201 `{ fileId, uploadUrl, expiresAt }` atau `{ fileId, uploadVia: "API" }` untuk KTP/SURAT_CP | 400, 403 | files MENUNGGU_UNGGAH |
| PUT `/files/{fileId}/content` | Unggah berkas sensitif via backend (envelope) | pemilik | biner ≤ 5 MB; MIME dicek dari magic bytes | 204 | 413, 415 | files AKTIF |
| POST `/files/{fileId}/complete` | Konfirmasi unggah langsung | pemilik | sha256 | 204 | 409 | Worker hapus EXIF |
| GET `/files/{fileId}/view-url` | URL lihat (FR-026, FR-072) | pemilik; admin:AKSES_DOKUMEN untuk `sensitivity=TINGGI`; admin dasar untuk foto hibah/bukti; CP terkait untuk bukti kirim/foto barang | Admin wajib `purposeCode` + `purposeText` | 200 `{ url, expiresAt }` (5 menit; pratinjau ber-watermark untuk Admin) | 403, 404 | FILE_ACCESSED + change_history (tujuan) |

### 2.5 `verification` (M03)

| Method & URL | Tujuan | Otorisasi | Input & validasi | Respons | Error | Efek |
|---|---|---|---|---|---|---|
| GET `/admin/queues/{type}` | Antrean (FR-025): donatur, organisasi, cp, pengajuan, hibah, banding, eskalasi | admin | filter, cursor | 200 item + `waitingSince`, `slaBreached` | — | — |
| GET `/admin/subjects/{type}/{id}` | Panel verifikasi | admin +BR-29 | — | 200 data subjek + checklist + riwayat (FR-101, FR-102) | 403 konflik | DONOR_IDENTITY_ACCESSED bila Donatur |
| PUT `/admin/subjects/{type}/{id}/checklist` | Simpan hasil butir (FR-120) | admin +BR-29 | `items[{itemCode, result, note?}]`, item harus milik checklist subjek | 200 | 400 | CHECKLIST_RECORDED |
| POST `/admin/subjects/{type}/{id}/decision` | Keputusan (FR-005, FR-027, FR-100) | admin +BR-29 | `decision`; `reasonCode`+`reasonText` wajib bila bukan TERVERIFIKASI; `version` | 200 status baru | 422 `CHECKLIST_INCOMPLETE` (daftar butir), 422 `PRIMARY_CP_NOT_VERIFIED` (BR-19), 409 | T-DON-02..05, T-ORG-03..05, T-CP-04..06, T-REQ-02..04, T-ITM-02..04; skor pertama untuk pengajuan |
| POST `/admin/subjects/{type}/{id}/request-ktp` | Minta KTP Donatur (CK-DON-05) | admin | `indicator` ∈ {a,b,c,d} | 200 | 422 tanpa indikator | T-DON-03 |
| POST `/admin/aid-requests/{id}/calibration` | Kalibrasi (FR-110) | admin +BR-29 | `urgencyVerified?`, `vulnerableCountVerified?` ≤ n; `reason` | 200 snapshot baru | 409 bila DALAM_PROSES | SCORE_CALIBRATED |
| POST `/admin/field-visits` | Catat verifikasi lapangan (FR-028) | admin | org, tanggal, hasil | 201 | — | — |
| POST `/admin/flags` / DELETE `/admin/flags/{id}` | Tandai/cabut (FR-106) | admin | subjek, `kind`, `reasonCode` | 201/204 | — | FLAG_SET/CLEARED; FR-122 bila DICURIGAI |
| POST `/admin/suspensions` / `/admin/reinstatements` | Tangguhkan/pulihkan Donatur/organisasi (FR-133) | admin +BR-29 | subjek, alasan | 200 ringkasan efek | — | T-DON-07/08, T-ORG-08/08b; efek berantai |
| GET `/admin/duplicates?organizationId=` | Kandidat duplikat (FR-089) | admin | — | 200 | — | — |

### 2.6 `aid-request` (M04)

| Method & URL | Tujuan | Otorisasi | Input & validasi | Respons | Error | Efek |
|---|---|---|---|---|---|---|
| POST `/aid-requests` | Buat pengajuan (FR-087) | cp:KELOLA_PENGAJUAN; organisasi TERVERIFIKASI | `catalogItemId` aktif; `qtyRequested` ≥ 1; `beneficiaries` ≥ 1; `vulnerableCount` 0..n; `urgency`; `reasonText` 20–500, lolos filter kata; `honestyDeclared=true`; `attachmentFileIds` ≤ 3 | 201 | 409 `QUOTA_EXCEEDED`, 422 `BLOCKED_WORDS`, 403 | T-REQ-01 |
| GET `/aid-requests?scope=organization` | Daftar pengajuan organisasi | cp | — | 200 `CpAidRequestView` (langkah tampilan §7.5, `sDisplay`) | — | — |
| GET `/aid-requests/{id}` | Detail | cp (organisasi sama) / admin | — | 200 | 404 | — |
| GET `/aid-requests/preview` | Pratinjau kartu Donatur (FR-016) | cp:KELOLA_PENGAJUAN | body draf | 200 `DonorCardView` | — | — |
| PUT `/aid-requests/{id}` | Revisi (FR-018) | cp:KELOLA_PENGAJUAN | status PERLU_REVISI; `version` | 200 | 409 | T-REQ-03 (kuota tidak bertambah) |
| POST `/aid-requests/{id}/cancel` | Batal (FR-019) | cp:KELOLA_PENGAJUAN | `reasonCode` | 200 | 409 bila matching DISETUJUI_DONATUR | T-REQ-07; matching DICOCOKKAN → DIBATALKAN |

### 2.7 `donation` (M05)

| Method & URL | Tujuan | Otorisasi | Input & validasi | Respons | Error | Efek |
|---|---|---|---|---|---|---|
| POST `/donations` | Daftar hibah (FR-020, FR-021) | donatur✓ | item aktif; qty ≥ 1; 1–5 foto; `pickup{lat,lng,address}` di wilayah uji coba; `readyFrom<readyUntil`; `preferredMethod`; makanan: `bestBefore` ≥ sekarang+2 jam, halal & sealed true | 201 | 400, 403 | T-ITM-01 |
| GET `/donations?scope=mine` | Hibah saya | donatur | — | 200 | — | — |
| PUT `/donations/{id}` | Ubah (FR-024) | donatur pemilik | status DIAJUKAN/PERLU_REVISI/TERVERIFIKASI; field inti terkunci DALAM_PROSES | 200 | 409 `FIELDS_LOCKED` | T-ITM-03 bila revisi; bila TERVERIFIKASI & field inti berubah → kembali DIAJUKAN (TD-26, perlu konfirmasi PD-07) |
| POST `/donations/{id}/withdraw` | Tarik (FR-024) | donatur pemilik | — | 200 | 409 bila matching DISETUJUI_DONATUR | T-ITM-07 |

### 2.8 `scoring` & `matching` (M06, M07)

| Method & URL | Tujuan | Otorisasi | Input & validasi | Respons | Error | Efek |
|---|---|---|---|---|---|---|
| GET `/admin/match-queue` | Antrean hibah (FR-032) | admin | — | 200 terurut | — | — |
| POST `/admin/candidate-runs` | Hitung kandidat (FR-031, FR-121) | admin | `donationId` **atau** `aidRequestId` | 201 lihat §3.3 | 404, 409 objek tidak TERVERIFIKASI | snapshot skor per kandidat |
| GET `/admin/candidate-runs/{id}` | Lihat hasil + penjelasan | admin | — | 200 | — | — |
| POST `/admin/matches` | Buat matching (FR-066, FR-103, FR-111) | admin +BR-29 | `candidateRunId` belum kedaluwarsa (15 menit); pasangan eligible; `selectionReason` bila rank ≠ 1; CK-MAT wajib lolos | 201 lihat §3.4 | 409 `ACTIVE_MATCH_EXISTS`, 410 `CANDIDATE_RUN_STALE`, 422 `CHECKLIST_INCOMPLETE` | T-MAT-01, T-REQ-05, T-ITM-05 |
| GET `/donor/matches` | Matching untuk Donatur | donatur | — | 200 `DonorMatchView` (FR-035) | — | — |
| POST `/donor/matches/{id}/approve` | Setujui (FR-036) | donatur pemilik | `deliveryMethod`; `acknowledgedAnonymityWarning` wajib bila anonim & METODE_1 | 200 `DonorMatchApprovedView` (§3.5) | 409 `ALREADY_DECIDED`, 410 tenggat lewat | T-MAT-02, T-SHP-01, DATA_DISCLOSED (M1) |
| POST `/donor/matches/{id}/reject` | Tolak (FR-037) | donatur pemilik | `reasonCode` (+teks bila LAINNYA) | 200 | 409 | T-MAT-03, T-REQ-06, T-ITM-06; evaluasi bias |
| POST `/admin/matches/{id}/cancel` | Batalkan DICOCOKKAN | admin | alasan | 200 | 409 | T-MAT-06 |
| POST `/admin/score-replays` | Hitung ulang skor dari snapshot untuk audit reproduksibilitas (FR-121, NFR-029) | admin | `scoreSnapshotId` | 200 `{ identical: true, recomputed }` | 404 | Tidak mengubah data |
| GET/POST `/admin/config-versions` | Lihat/buat versi konfigurasi (FR-060) | admin:KELOLA_KONFIGURASI | skema params; bobot jumlah 1.00; `reason` | 201 | 422 | CONFIG_CHANGED |
| POST `/admin/config-versions/{id}/activate` | Aktifkan | admin:KELOLA_KONFIGURASI (Admin berbeda dari pembuat — TD-27) | — | 200 | 403 pembuat sama | CONFIG_CHANGED |

### 2.9 `shipping` (M08, M09)

| Method & URL | Tujuan | Otorisasi | Input & validasi | Respons | Error | Efek |
|---|---|---|---|---|---|---|
| GET `/shipments/{id}` | Detail | donatur pemilik / cp terkait / admin | — | 200 proyeksi per audiens | 404 | — |
| PUT `/donor/shipments/{id}/method1-details` | Rincian Metode 1 (FR-091) | donatur pemilik; status MENUNGGU_RINCIAN | `mode` (ANTAR_SENDIRI/KURIR_PIHAK_KETIGA); bila kurir: `courierName`, `trackingNo?`, `feeToOrg` (wajib true/false), `feeAmount` > 0 bila true, `paymentMode`; `eta` | 200 status baru | 400 `FEE_DECLARATION_REQUIRED` | T-SHP-02a/02b, T-QUO-01 |
| POST `/donor/shipments/{id}/method-change` | Ganti metode (FR-125) | donatur pemilik; MENUNGGU_RINCIAN | `method` | 200 | 409 | Penawaran aktif DIBATALKAN; DATA_DISCLOSED bila ke M1 |
| PUT `/admin/shipments/{id}/method2-details` | Rincian Metode 2 (FR-092) | admin +BR-29 | `courierServiceId`, `estimatedFee` (> 0 kecuali RELAWAN), `paymentMode` (DIBAYAR_ORG_SAAT_PESAN wajib bila `supports_cod=false`), `pickupSchedule` | 200 | 422 | T-SHP-03/03b, T-QUO-01 |
| POST `/shipments/{id}/quotes/{quoteId}/approve` | Setujui ongkir (FR-094) | cp:SETUJUI_ONGKIR | `version` quote | 200 | 409 `ALREADY_DECIDED`, 410 tenggat | T-QUO-02, T-SHP-04 atau T-SHP-08 |
| POST `/shipments/{id}/quotes/{quoteId}/reject` | Tolak ongkir | cp:SETUJUI_ONGKIR | `reasonCode` | 200 | 409 | T-QUO-03, T-SHP-05 / T-SHP-09 |
| POST `/admin/shipments/{id}/booking` | Catat pemesanan kurir (FR-124) | admin (booked_by=ASA_KITA) | `bookingRef`, `courierName`, `courierContact`, `actualFee` | 200 `KURIR_DIPESAN` **atau** `MENUNGGU_PERSETUJUAN_ULANG` bila actualFee > approved | 409 status | T-SHP-06 / T-SHP-07 |
| POST `/shipments/{id}/org-booking` | Varian organisasi memesan (FR-124) | cp:SETUJUI_ONGKIR; `booked_by=ORGANISASI` | sama | 200 | 403 bila jasa mendukung COD dan Admin belum menetapkan varian | T-SHP-06/07 |
| POST `/shipments/{id}/fee-revision` | Revisi naik sebelum dispatch (FR-095) | donatur pemilik (M1) / admin (M2) | `newAmount` > approved | 200 | 409 | T-SHP-07, T-QUO-05, T-QUO-01 |
| POST `/admin/shipments/{id}/booking-cancel` | Kurir gagal jemput, pesan ulang | admin | alasan | 200 | — | T-SHP-12b |
| POST `/shipments/{id}/dispatch` | Tandai dikirim (FR-043, FR-097) | donatur pemilik (M1 dari SIAP_DIKIRIM; M2 dari KURIR_DIPESAN) / admin (M2) | `proofFileIds` ≥ 1; CK-SHP-01..04 lolos (M1 otomatis); tidak ada flag DITAHAN | 200 | 422 `CHECKLIST_INCOMPLETE`, 423 `SHIPMENT_ON_HOLD`, 409 | T-SHP-10; notifikasi CP |
| POST `/shipments/{id}/cancel` | Batal (FR-126) | admin (alasan) / donatur pemilik sebelum KURIR_DIPESAN | `reasonCode` (`BARANG_TIDAK_TERSEDIA` → hibah DITARIK) | 200 | 409 `ALREADY_DISPATCHED` | T-SHP-11 + efek |
| POST `/admin/shipments/{id}/fail` | Gagal (T-SHP-12) | admin | `reasonCode`, `itemStillAvailable` | 200 | 409 | T-SHP-12 + efek |
| POST `/shipments/{id}/receipt` | Konfirmasi terima (FR-045) | cp:KELOLA_PENERIMAAN | 1–3 foto; `qtyOk`, `fitOk`; `qtyReceived` ≤ alokasi; `rating?`; `prayer?`, `prayerPublic` | 201 | 409 status ≠ DIKIRIM | T-SHP-13 |
| PUT `/shipments/{id}/payment-status` | Status bayar (FR-096) | cp:KELOLA_PENERIMAAN | `paymentStatus`, `paidAmount?`, `proofFileId?` | 200 | — | Bila paidAmount > approved → laporan SELISIH_ONGKIR (FR-134) |
| POST `/admin/shipments/{id}/complete` | Selesai (FR-046) | admin +BR-29 | CK-SHP-05 lolos | 200 | 422 | T-SHP-14 + T-MAT-05 + pemenuhan |
| POST `/admin/shipments/{id}/reupload-request` | Minta unggah ulang bukti (FR-048) | admin | `fileId`, alasan | 200 | — | — |

### 2.10 `appeal-report` (M10)

| Method & URL | Tujuan | Otorisasi | Input & validasi | Respons | Error | Efek |
|---|---|---|---|---|---|---|
| POST `/appeals` | Ajukan banding (FR-050, FR-014) | donatur (keputusan atas dirinya/hibahnya); cp-utama (organisasi/CP); cp:KELOLA_PENGAJUAN (pengajuan, kebutuhan mendesak) | `type`, `decisionId?`, `body` 20–1000; ≤ 30 hari sejak keputusan | 201 | 409 `APPEAL_EXISTS`, 410 lewat 30 hari | T-APL-01 |
| POST `/admin/appeals/{id}/claim` | Ambil untuk ditinjau | admin, bukan pemutus awal, +BR-29 | — | 200 | 403 `CONFLICT_OF_INTEREST` | T-APL-02 |
| POST `/admin/appeals/{id}/decision` | Putus | admin peninjau | `decision`, `reason` | 200 | 409 | T-APL-03 + efek |
| POST `/reports` | Lapor kendala/penyalahgunaan (FR-049, FR-051) | akun (kendala: cp:KELOLA_PENERIMAAN) | `type`, subjek, `body` | 201 | — | T-RPT-01; kendala menahan pengingat |
| POST `/admin/reports/{id}/resolve` | Tindak lanjut | admin | `resolutionCode`; kendala: `outcome` DITERIMA (dengan qty & bukti CP) / GAGAL | 200 | — | T-SHP-13 / T-SHP-12 |

### 2.11 `admin-governance` (FR-131)

| Method & URL | Tujuan | Otorisasi | Input & validasi | Respons | Error | Efek |
|---|---|---|---|---|---|---|
| POST `/admin/admin-requests` | Ajukan Admin baru / beri / cabut izin | admin:KELOLA_ADMIN + step-up | `type`, target, izin | 201 MENUNGGU_PERSETUJUAN | 403 target = diri sendiri | T-ADM-01, ADMIN_REQUESTED |
| POST `/admin/admin-requests/{id}/approve` / `reject` | Putus | admin:KELOLA_ADMIN lain + step-up | — | 200 | 403 pengaju sama | T-ADM-02, ADMIN_APPROVED |
| POST `/admin/admins/{id}/permissions/{perm}/revoke-now` | Cabut izin langsung (aman, mengurangi hak) | admin:KELOLA_ADMIN | alasan | 200 | 409 bila menyisakan < 2 Admin `KELOLA_ADMIN` | Permission revoked |
| POST `/admin/conflict-declarations` | Deklarasi keterkaitan | admin | subjek | 201 | — | — |

Bootstrap Admin **tidak** memiliki endpoint HTTP (lihat keamanan §6).

### 2.12 `privacy`, `audit`, `reporting`, `master-data`

| Method & URL | Tujuan | Otorisasi | Catatan |
|---|---|---|---|
| POST `/admin/legal-holds`, POST `/admin/legal-holds/{id}/release` | FR-128 | admin:LEGAL_HOLD + step-up | `reviewBy` ≤ 90 hari |
| GET `/admin/audit-log` | Lihat audit (pseudonim) | admin | Filter objek/aksi/waktu; pseudonim aktor dapat diselesaikan ke nama akun hanya untuk akun yang masih ada dan hanya bagi admin:LIHAT_RIWAYAT_PERUBAHAN (tercatat) |
| GET `/admin/change-history/{id}` | Nilai lama/baru, alasan | admin:LIHAT_RIWAYAT_PERUBAHAN | Tercatat CHANGE_HISTORY_VIEWED |
| POST `/admin/audit-integrity-checks` | Pemeriksaan integritas sesuai permintaan (FR-073) | admin | Hasil per segmen |
| GET `/admin/donors/{id}/identity` | Identitas Donatur di luar tugas antrean | admin:AKSES_IDENTITAS_DONATUR + step-up | `purpose` wajib; DONOR_IDENTITY_ACCESSED |
| GET `/public/metrics` | Dasbor publik (FR-055) | publik | Sel < 5 → `"<5"`; di-cache 1 jam |
| GET `/admin/kpis` | KPI (FR-030) | admin | — |
| GET `/admin/search?id=` | Pencarian ID (FR-077) | admin | ID tepat saja |
| GET `/master/districts`, `/master/catalog-items`, `/master/org-categories` | Referensi | publik/akun | — |
| CRUD `/admin/master/*` (katalog, jasa kirim, mitra, relawan, kata terlarang, kecamatan) | FR-058, FR-059, FR-062, FR-063, FR-075, FR-076, FR-114 | admin:KELOLA_KONFIGURASI (mitra/relawan: admin dasar) | Nonaktif, bukan hapus, bila sudah dirujuk |
| GET `/notifications`, POST `/notifications/{id}/read` | Notifikasi dalam aplikasi | akun | Hanya milik sendiri |

---

## 3. Contoh request/response endpoint kritis

### 3.1 Login

```http
POST /api/v1/auth/login
{ "phone": "+6281234567890", "password": "••••••••" }
```
```json
200 OK
{ "token": "sess_8f3c…", "expiresAt": "2026-12-14T20:00:00Z",
  "roles": ["DONATUR", "CP"], "activeRole": "DONATUR", "stepUpRequired": false }
```

### 3.2 Membuat pengajuan

```http
POST /api/v1/aid-requests
Idempotency-Key: 3b0c…
{ "catalogItemId": "itm_beras5kg", "qtyRequested": 50, "beneficiaries": 40,
  "vulnerableCount": 37, "urgency": "MENDESAK",
  "reasonText": "Stok dapur umum posko habis setelah banjir minggu ini.",
  "honestyDeclared": true, "attachmentFileIds": [] }
```
```json
201 Created
{ "id": "req_01J…", "status": "DIAJUKAN", "displayStep": 1, "version": 1,
  "quota": { "active": 2, "limit": 2 } }
```

### 3.3 Hasil kandidat (Admin)

```json
201 Created
{ "candidateRunId": "run_01J…", "evaluatedAt": "2026-12-14T08:00:00Z",
  "configVersion": 1, "validUntil": "2026-12-14T08:15:00Z",
  "assumptions": ["RD-01","RD-02","RD-03","RD-04","RD-05"],
  "candidates": [
    { "rank": 1, "recommended": true, "aidRequestId": "req_A",
      "organization": { "category": "Dapur umum/Posko bencana", "districtName": "…" },
      "distanceKm": "3.2", "allocationQty": 20,
      "score": { "u": 100, "k": 93, "l": 87, "p": 75, "sExact": "90.6500", "sStored": "90.7", "sDisplay": 91 },
      "explanation": ["U=100 (Mendesak, terverifikasi)", "K=round(100×37/40)=93", "L=round(26×100/30)=87", "P=100−25×1=75"] }
  ],
  "excluded": [ { "aidRequestId": "req_B", "failedFilters": ["E5: jarak 12,4 km > radius 10 km"] } ] }
```

### 3.4 Membuat matching

```http
POST /api/v1/admin/matches
Idempotency-Key: 9a1e…
{ "candidateRunId": "run_01J…", "donationId": "don_X", "aidRequestId": "req_A",
  "selectionReason": null, "donationVersion": 3, "aidRequestVersion": 5 }
```
```json
201 Created
{ "matchId": "mat_01J…", "status": "DICOCOKKAN", "qtyAllocated": 20,
  "responseDeadline": "2026-12-17T08:00:00Z" }
```
Error bila proses lain sudah mengambil pengajuan yang sama:
```json
409 Conflict
{ "error": { "code": "ACTIVE_MATCH_EXISTS", "message": "Pengajuan ini sudah dicocokkan dengan hibah lain. Muat ulang kandidat." } }
```

### 3.5 Donatur menyetujui matching — proyeksi Metode 1

```json
200 OK
{ "matchId": "mat_01J…", "status": "DISETUJUI_DONATUR", "deliveryMethod": "METODE_1",
  "shipment": { "id": "shp_01J…", "status": "MENUNGGU_RINCIAN" },
  "recipient": { "organizationName": "Posko Peduli RW 05", "deliveryAddress": "Jl. …",
                 "primaryCp": { "name": "Bapak R.", "whatsapp": "+62812…" } } }
```
Untuk Metode 2 objek `recipient` hanya memuat `category` dan `districtName` (SKPL §9.3).

### 3.6 CP melihat pengiriman — Donatur anonim (FR-136)

```json
200 OK
{ "id": "shp_01J…", "status": "MENUNGGU_PERSETUJUAN_ONGKIR", "displayStep": 2,
  "displayLabel": "Perlu persetujuan ongkir",
  "donor": { "label": "Donatur Anonim" },
  "item": { "name": "Beras 5 kg", "qtyAllocated": 20 },
  "method": "METODE_2",
  "pendingQuote": { "id": "quo_01J…", "amount": 25000, "courierService": "Kurir lokal",
                    "paymentMode": "BAYAR_DI_TUJUAN", "deadline": "2026-12-15T08:00:00Z", "version": 1 } }
```
`CpShipmentView` **tidak memiliki field** untuk nama asli, No. WA, email, alamat jemput, foto profil, atau ID akun Donatur. Bila Donatur tidak anonim, `donor` = `{ "label": "<nama tampilan>" }`. Ini dijaga oleh tipe DTO dan uji kontrak (testing §4).

### 3.7 Persetujuan ongkir

```http
POST /api/v1/shipments/shp_01J…/quotes/quo_01J…/approve
Idempotency-Key: 77c2…
{ "version": 1 }
```
```json
200 OK
{ "quote": { "id": "quo_01J…", "status": "DISETUJUI" },
  "shipment": { "status": "SIAP_DIKIRIM", "approvedFee": 25000 } }
```
Bila CP lain lebih dulu memutus:
```json
409 Conflict
{ "error": { "code": "ALREADY_DECIDED", "message": "Penawaran ini sudah diputuskan oleh CP lain." } }
```

### 3.8 Pemesanan kurir dengan biaya naik

```http
POST /api/v1/admin/shipments/shp_01J…/booking
{ "bookingRef": "ORD-55812", "courierName": "…", "courierContact": "+62…", "actualFee": 32000, "version": 4 }
```
```json
200 OK
{ "status": "MENUNGGU_PERSETUJUAN_ULANG",
  "message": "Biaya aktual Rp32.000 melebihi yang disetujui (Rp25.000). Pemesanan ditahan sampai organisasi menyetujui ulang.",
  "revisedQuote": { "id": "quo_01K…", "amount": 32000, "status": "DIAJUKAN", "supersedes": "quo_01J…" } }
```

### 3.9 Penghapusan akun ditolak

```json
409 Conflict
{ "error": { "code": "ACTIVE_TRANSACTIONS",
  "message": "Akun belum dapat dihapus karena masih ada transaksi berjalan.",
  "details": { "blocking": ["PENGIRIMAN_BELUM_SELESAI"] } } }
```

## 4. Aturan anti-kebocoran data Donatur di API

1. Presenter per audiens; respons CP dibangun dari `CpView` yang tidak mempunyai field identitas Donatur.
2. Endpoint CP tidak menerima parameter `include`/`fields` bebas.
3. Pesan error tidak memuat data objek lain (mis. "nomor sudah terdaftar" tanpa nama pemilik).
4. ID Donatur tidak pernah dikirim ke klien CP; tautan antarobjek memakai ID pengiriman/matching.
5. Payload notifikasi dan template WA untuk CP dibuat dari `CpView` yang sama.
6. Bukti kirim dari Donatur yang dilihat CP: hanya foto barang/resi; Admin memeriksa bahwa foto tidak memuat wajah/alamat (FR-048). Risiko residual: Donatur mengunggah foto berisi data pribadinya (TI-09).
