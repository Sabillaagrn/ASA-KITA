# Daftar Periksa Keamanan

Status per commit terakhir di `feature/testing-seed`. ✅ = ada dan diuji otomatis, ☑️ = ada tetapi belum diuji otomatis, ❌ = belum ada.

## Autentikasi & sesi
- ✅ Login hanya No. WA + sandi (RD-15); sandi di-hash argon2id; penguncian setelah 5 gagal selama 15 menit (FR-137).
- ✅ OTP 4 digit (Admin: `OTP_DIGITS_ADMIN`, default 4) dikirim lewat WA, tidak pernah ada di respons API, sekali pakai, dan dibatasi percobaan.
- ✅ Sesi opaque (token di-hash di DB), cookie HttpOnly + SameSite, CSRF double-submit untuk cookie.
- ✅ Step-up OTP Admin dengan rotasi token; tindakan berisiko perlu step-up ≤ 15 menit; idle Admin 30 menit.
- ❌ Pengiriman WA nyata (PD-04). **Autentikasi production belum siap.**

## Otorisasi
- ✅ RBAC deklaratif `@Auth` (peran, izin Admin, izin CP, CP Utama, Donatur terverifikasi). Guard global: semua endpoint butuh sesi kecuali yang ditandai `@Public()`.
- ✅ Hak eksklusif CP Utama tidak dapat didelegasikan; izin yang bisa didelegasikan hanya KELOLA_PENGAJUAN, KELOLA_PENERIMAAN, dan SETUJUI_ONGKIR.
- ✅ Empat-mata (dua Admin) untuk izin Admin; konflik kepentingan (BR-16/BR-29) pada banding dan keputusan.
- ✅ Tidak ada route HTTP untuk bootstrap Admin; bootstrap hanya lewat skrip CLI.

## Privasi & data
- ✅ CP tidak pernah menerima identitas, kontak, alamat, atau ID Donatur (`CpShipmentView`, diuji e2e).
- ✅ Identitas Donatur untuk Admin hanya dengan AKSES_IDENTITAS_DONATUR, tujuan, dan step-up segar; setiap akses diaudit dengan pseudonim.
- ✅ PII dienkripsi AES-256-GCM per kolom; blind index HMAC untuk No. WA; berkas dienkripsi envelope dengan URL sementara; setiap akses diaudit.
- ✅ Audit log append-only, berantai hash, tanpa PII mentah; catatan bebas disimpan terpisah dan bisa diredaksi.
- ✅ Retensi KTP 30 hari setelah keputusan final, kecuali di bawah legal hold (diuji integrasi).
- ✅ Penghapusan akun: tombstone + crypto-shredding.
- ☑️ EXIF lokasi dihapus dari foto, magic bytes dicek, batas 5 MB.
- ❌ Watermark pratinjau berkas Admin (FR-072).
- ❌ Kunci dari KMS (sekarang dari env, KI-04).
- ❌ Replay `erasure_ledger` setelah restore.

## Aplikasi & infrastruktur
- ✅ Validasi DTO (class-validator, whitelist, forbidNonWhitelisted).
- ✅ Idempotency-Key wajib untuk POST terautentikasi.
- ☑️ Helmet, CORS allowlist dari `CORS_ORIGINS`, rate limit global + OTP.
- ✅ Log JSON tanpa PII (redaksi otomatis), `requestId` di setiap respons.
- ✅ `npm run secrets:check` di CI; `.env`, kunci, dan dump ditolak.
- ✅ Image Docker non-root dengan HEALTHCHECK.
- ✅ Env production menolak mock WhatsApp, storage lokal, dan cookie tidak aman.
- ❌ SAST, dependency scan terjadwal, DAST (ZAP), dan uji penetrasi (PD-11).
- ❌ Metrik dan peringatan keamanan (anomali akses > 60/jam).

## Sebelum rilis
1. `npm run quality-gate` hijau.
2. `npm audit --omit=dev` ditinjau.
3. PD-04 dan PD-05 diputuskan, dan kredensial disimpan di secret manager.
4. Minimal 3 Admin di-bootstrap.
5. DAST ke staging.
