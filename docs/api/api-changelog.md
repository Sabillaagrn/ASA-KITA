# Changelog API

Prefix: `/api/v1`. Kontrak lengkap ada di [openapi.yaml](openapi.yaml), yang dihasilkan dari kode. Perubahan yang memutus kompatibilitas akan menaikkan prefix versi. Selama `v1` belum dirilis, perubahan kecil masih mungkin terjadi dan dicatat di sini.

## v1 — belum dirilis (2026-12-15)

Rilis awal kontrak. Ada 128 operasi: 125 berstatus implemented dan 3 partial. Daftar lengkapnya ada di [api-endpoint-matrix.md](api-endpoint-matrix.md).

### Status partial
- `GET /files/{id}/view-url`: belum ada watermark pratinjau Admin (FR-072).
- `POST /admin/audit-integrity-checks`: memverifikasi satu segmen rantai saja.
- `GET /public/metrics`: nama organisasi tidak ditampilkan; sel < 5 dikembalikan sebagai `"<5"`.

### Mock-only (efek ke luar disimulasikan)
- OTP dan WhatsApp (`/auth/*`, notifikasi WA) memakai `MockMessageSender`, sampai PD-04 diputuskan.

### Catatan kontrak
- Envelope respons: `{success,data,meta:{requestId,pagination?}}`. `GET /notifications` menambahkan `meta.unreadCount`.
- `POST /auth/register` dan `POST /auth/otp/resend` mengembalikan **202**. Kode OTP tidak pernah ada di respons.
- Setelah `POST /auth/step-up`, token sesi **dirotasi**; token lama langsung 401.
- Nilai NUMERIC (skor, ongkir) dikirim sebagai **string desimal**. `sDisplay` dikirim sebagai integer (half-up).
- Kode error baru yang ditandai `*` di [api-error-catalog.md](api-error-catalog.md) adalah tambahan terhadap Task 04.
