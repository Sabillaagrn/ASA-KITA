# Katalog Error API ASA KITA

> **Dihasilkan otomatis** dari `src/common/errors/error-catalog.ts` oleh `npm run openapi:generate`. Jangan diedit manual.

Format semua error:

```json
{ "success": false, "error": { "code": "VERSION_CONFLICT", "message": "…", "details": { "currentVersion": 3 } }, "meta": { "requestId": "…" } }
```

- `code` stabil (bahasa Inggris) — FE bercabang berdasarkan `code`, bukan `message`.
- `message` bahasa Indonesia santun; boleh ditampilkan langsung, tetapi dapat diganti teks FE.
- `details`: `VALIDATION_ERROR` → array `{ field, message }`; konflik status → `{ currentStatus, transition }`; lainnya objek atau null.
- 404 juga dipakai untuk objek yang **tidak boleh diketahui keberadaannya** oleh pemanggil (anti-enumerasi).
- 429 menyertakan header `Retry-After`.

Total 48 kode.

| HTTP | Kode | Pesan bawaan | Asal |
|---|---|---|---|
| 400 | `IDEMPOTENCY_KEY_REQUIRED` | Header Idempotency-Key wajib untuk permintaan ini. | tambahan implementasi |
| 400 | `VALIDATION_ERROR` | Data yang dikirim tidak valid. | Task 04 §1.1 |
| 401 | `INVALID_CREDENTIALS` | No. WA atau kata sandi salah. | tambahan implementasi |
| 401 | `SESSION_EXPIRED` | Sesi Anda telah berakhir. Silakan masuk kembali. | Task 04 §1.1 |
| 401 | `UNAUTHENTICATED` | Silakan masuk terlebih dahulu. | Task 04 §1.1 |
| 403 | `CONFLICT_OF_INTEREST` | Anda terkait dengan objek ini sehingga tidak dapat memprosesnya. | Task 04 §1.1 |
| 403 | `CSRF_TOKEN_INVALID` | Token keamanan tidak valid. Muat ulang halaman. | tambahan implementasi |
| 403 | `FORBIDDEN` | Anda tidak memiliki akses untuk tindakan ini. | Task 04 §1.1 |
| 403 | `PERMISSION_REQUIRED` | Tindakan ini memerlukan izin tambahan. | Task 04 §1.1 |
| 403 | `ROLE_REQUIRED` | Pilih peran yang sesuai untuk tindakan ini. | tambahan implementasi |
| 403 | `STEP_UP_REQUIRED` | Verifikasi tambahan (OTP) diperlukan. | Task 04 §1.1 |
| 404 | `NOT_FOUND` | Data tidak ditemukan. | Task 04 §1.1 |
| 409 | `ACTIVE_MATCH_EXISTS` | Hibah atau pengajuan ini sudah memiliki matching aktif. Muat ulang kandidat. | Task 04 §1.1 |
| 409 | `ACTIVE_TRANSACTIONS` | Masih ada transaksi berjalan. | Task 04 §1.1 |
| 409 | `ADDRESS_LOCKED_ACTIVE_SHIPMENT` | Alamat tidak dapat diubah selama ada pengiriman berjalan. | Task 04 §1.1 |
| 409 | `ALREADY_CP` | Akun ini sudah menjadi CP aktif di organisasi lain. | Task 04 §1.1 |
| 409 | `ALREADY_DECIDED` | Data ini sudah diputuskan sebelumnya. | Task 04 §1.1 |
| 409 | `ALREADY_DISPATCHED` | Barang sudah dikirim sehingga tidak dapat dibatalkan. | Task 04 §1.1 |
| 409 | `APPEAL_EXISTS` | Banding untuk keputusan ini sudah diajukan. | Task 04 §1.1 |
| 409 | `DUPLICATE` | Data sudah terdaftar. | Task 04 §1.1 |
| 409 | `FIELDS_LOCKED` | Data inti terkunci selama proses penyaluran. | Task 04 §1.1 |
| 409 | `IDEMPOTENCY_IN_PROGRESS` | Permintaan yang sama sedang diproses. | tambahan implementasi |
| 409 | `MIN_ADMINS_REQUIRED` | Tindakan ini menyisakan kurang dari 2 Admin pengelola. | tambahan implementasi |
| 409 | `PRIMARY_CP_TRANSFER_REQUIRED` | Alihkan peran CP Utama terlebih dahulu. | Task 04 §1.1 |
| 409 | `QUOTA_EXCEEDED` | Kuota pengajuan aktif organisasi sudah penuh. | Task 04 §1.1 |
| 409 | `TRANSITION_NOT_ALLOWED` | Tindakan ini tidak dapat dilakukan pada status saat ini. | Task 04 §1.1 |
| 409 | `VERSION_CONFLICT` | Data telah diubah oleh pihak lain. Muat ulang lalu coba lagi. | Task 04 §1.1 |
| 410 | `CANDIDATE_RUN_STALE` | Daftar kandidat sudah lebih dari 15 menit. Hitung ulang kandidat. | Task 04 §1.1 |
| 410 | `DEADLINE_PASSED` | Batas waktu sudah lewat. | tambahan implementasi |
| 410 | `INVITATION_EXPIRED` | Undangan sudah kedaluwarsa. | tambahan implementasi |
| 410 | `OTP_EXPIRED` | Kode OTP sudah kedaluwarsa. Minta kode baru. | Task 04 §1.1 |
| 410 | `URL_EXPIRED` | Tautan sudah kedaluwarsa. | Task 04 §1.1 |
| 413 | `PAYLOAD_TOO_LARGE` | Ukuran berkas melebihi 5 MB. | Task 04 §1.1 |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | Jenis berkas tidak didukung (hanya JPEG, PNG, PDF). | Task 04 §1.1 |
| 422 | `BLOCKED_WORDS` | Teks memuat kata yang tidak diperbolehkan. Mohon perbaiki. | Task 04 §1.1 |
| 422 | `BUSINESS_RULE_VIOLATION` | Permintaan melanggar aturan bisnis. | Task 04 §1.1 |
| 422 | `CHECKLIST_INCOMPLETE` | Butir wajib daftar periksa belum lolos semuanya. | Task 04 §1.1 |
| 422 | `EVIDENCE_REQUIRED` | Bukti yang diwajibkan belum lengkap. | Task 04 §1.1 |
| 422 | `FEE_DECLARATION_REQUIRED` | Pernyataan ongkir bagi organisasi wajib diisi. | Task 04 §1.1 |
| 422 | `IDEMPOTENCY_KEY_REUSED` | Idempotency-Key sudah dipakai untuk permintaan yang berbeda. | tambahan implementasi |
| 422 | `OTP_INVALID` | Kode OTP salah. | tambahan implementasi |
| 422 | `PRIMARY_CP_NOT_VERIFIED` | CP Utama organisasi belum terverifikasi. | Task 04 §1.1 |
| 423 | `ACCOUNT_LOCKED` | Akun dikunci sementara. Coba lagi nanti. | Task 04 §1.1 |
| 423 | `LEGAL_HOLD_ACTIVE` | Data sedang dalam penahanan hukum. | Task 04 §1.1 |
| 423 | `SHIPMENT_ON_HOLD` | Pengiriman sedang ditahan Admin. | Task 04 §1.1 |
| 429 | `RATE_LIMITED` | Terlalu banyak permintaan. Coba lagi beberapa saat lagi. | Task 04 §1.1 |
| 500 | `INTERNAL_ERROR` | Terjadi kesalahan pada server. Silakan coba lagi. | Task 04 §1.1 |
| 503 | `SERVICE_UNAVAILABLE` | Layanan sedang tidak tersedia. | Task 04 §1.1 |
