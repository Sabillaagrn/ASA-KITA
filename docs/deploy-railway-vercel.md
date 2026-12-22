# Deploy uji coba: BE di Railway, FE di Vercel

Panduan ini untuk lingkungan **staging** (uji coba tim). `NODE_ENV=production` masih ditolak oleh validasi env, karena WhatsApp masih mock (PD-04) dan storage lokal (PD-05). Itu disengaja.

Urutan: siapkan Railway, dapatkan domain BE, deploy FE di Vercel, lalu isi domain FE kembali ke Railway.

## 1. Railway (BE)

### 1.1 Proyek dan database
1. Buka railway.com, pilih **New Project**, lalu **Deploy from GitHub repo**, dan pilih `Sabillaagrn/ASA-KITA` branch `develop`.
2. Di proyek yang sama, pilih **New**, lalu **Database**, lalu **PostgreSQL**.
3. Railway membangun image dari `Dockerfile`. Langkah pre-deploy di `railway.json` ternyata tidak dijalankan Railway (Desember 2026), jadi migrasi dijalankan oleh API sendiri saat start lewat `RUN_MIGRATIONS_ON_START=true`. Migrasi aman diulang: yang sudah diterapkan dilewati.
4. Di service API, buka **Settings**, lalu **Networking**, lalu **Generate Domain**.

### 1.2 Variabel service API

| Variabel | Nilai |
| --- | --- |
| `NODE_ENV` | `staging` |
| `PORT` | `3000` (Dockerfile mengisi `APP_PORT=3000`; tanpa ini Railway mengarah ke port lain dan domain mengembalikan 502) |
| `RUN_MIGRATIONS_ON_START` | `true` |
| `APP_URL` | `https://${{RAILWAY_PUBLIC_DOMAIN}}` |
| `PUBLIC_WEB_URL` | domain Vercel, mis. `https://asa-kita.vercel.app` (dipakai di tautan undangan CP) |
| `CORS_ORIGINS` | domain Vercel; beberapa origin dipisah koma |
| `DATABASE_HOST` | `${{Postgres.PGHOST}}` |
| `DATABASE_PORT` | `${{Postgres.PGPORT}}` |
| `DATABASE_NAME` | `${{Postgres.PGDATABASE}}` |
| `DATABASE_USER` | `${{Postgres.PGUSER}}` |
| `DATABASE_PASSWORD` | `${{Postgres.PGPASSWORD}}` |
| `DATABASE_SSL` | `false` (jaringan privat Railway) |
| `SESSION_SECRET`, `ENCRYPTION_KEY`, `HMAC_KEY` | tiga kunci acak **berbeda**, lihat di bawah |
| `COOKIE_SECURE` | `true` |
| `WHATSAPP_PROVIDER` | `mock` |
| `DEMO_OTP_INBOX` | `true` untuk uji coba publik (lihat 1.4) |
| `COURIER_PROVIDER` | `manual` |
| `WORKER_ENABLED_IN_API` | `true` (job tenggat berjalan di proses API) |
| `LOG_LEVEL` | `info` |

Buat tiap kunci di komputer sendiri. Jalankan perintah ini tiga kali, sekali untuk tiap kunci:

```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

> **Penting:** `ENCRYPTION_KEY` mengenkripsi data pribadi (No. WA, berkas). Jangan pernah mengganti atau menghilangkannya setelah ada data, karena data lama tidak akan bisa dibaca lagi. Simpan ketiga kunci di password manager tim, jangan di chat atau repo.

### 1.3 Penyimpanan berkas (foto bukti, dokumen verifikasi)
Disk container Railway terhapus setiap deploy. Pilih salah satu:

- **Volume Railway (paling sederhana):**
  - pasang volume di service API dengan mount path `/app/storage`,
  - isi `STORAGE_DRIVER=local` dan `STORAGE_LOCAL_DIR=/app/storage`,
  - isi `RAILWAY_RUN_UID=0` agar proses boleh menulis ke volume.
- **S3-compatible (mis. Cloudflare R2), wajib sebelum production:**
  - isi `STORAGE_DRIVER=s3`,
  - isi `STORAGE_ENDPOINT`, `STORAGE_REGION`, `STORAGE_BUCKET`, `STORAGE_ACCESS_KEY`, dan `STORAGE_SECRET_KEY`,
  - untuk R2, isi juga `STORAGE_FORCE_PATH_STYLE=true`.

### 1.4 Kode OTP (mode demo)
WhatsApp masih mock, jadi tidak ada pesan yang benar-benar terkirim. Untuk uji coba, kode OTP ditampilkan di situs lewat kotak **WA simulasi (demo)** di pojok bawah:

- BE: `DEMO_OTP_INBOX=true` membuka `GET /api/v1/dev/otp-outbox` di staging.
- FE (Vercel): `VITE_DEMO_OTP_INBOX=true` menampilkan kotaknya.

> **Hanya untuk data contoh.** Kotak ini memperlihatkan 5 OTP terakhir kepada **siapa pun** yang membuka situs, termasuk OTP lupa sandi. Artinya, siapa pun bisa mengambil alih akun mana saja. Jangan daftarkan nomor atau data orang sungguhan. Validasi env menolak flag ini di `NODE_ENV=production`, dan tanpa flag FE kotaknya tidak ikut dibangun sama sekali.

Kode OTP juga tetap tercetak di **Deploy Logs** Railway (`[MOCK WA] … kode=1234`).

### 1.5 Admin pertama
Buka shell service API (`railway ssh` dari Railway CLI, atau menu shell di dashboard), lalu jalankan:

```
node dist/scripts/bootstrap-admin.js --admin1 "Nama Satu" "+6281..." --admin2 "Nama Dua" "+6281..."
```

Kode aktivasi tiap admin muncul di Deploy Logs dan di kotak WA simulasi. FE belum punya layar aktivasi Admin. Untuk sementara, aktifkan lewat Swagger di `https://<domain-railway>/docs`, endpoint `POST /auth/admin-activation`: isi kode tadi dan sandi baru. Setelah itu admin bisa masuk dari `/admin` di FE.

Data contoh (opsional, hanya untuk staging):

```
SEED_PASSWORD=<sandi-uji> node dist/scripts/seed.js
```

## 2. Vercel (FE)

1. Buka vercel.com, pilih **Add New**, lalu **Project**, dan impor repo FE `Sarahnurulyakin/ASA-KITA-`. Akun Vercel butuh akses ke repo itu; kalau tidak bisa, pemilik repo yang mengimpor.
2. Framework terdeteksi sebagai **Vite**. `vercel.json` sudah mengatur build `npm run build`, output `dist`, dan rute SPA, supaya `/admin` dan `/undangan/<token>` tidak 404 saat dibuka langsung.
3. Isi **Environment Variables**:
   - `VITE_API_BASE_URL` = `https://<domain-railway>/api/v1`
   - `VITE_ADMIN_WHATSAPP` = nomor WA Admin, format `62…` tanpa `+`
   - `VITE_DEMO_OTP_INBOX` = `true` (mode demo, lihat 1.4)
4. Deploy. Variabel `VITE_*` ditanam saat build, jadi setiap kali nilainya diubah, FE perlu **Redeploy**.

## 3. Sambungkan keduanya
1. Isi domain Vercel ke `CORS_ORIGINS` dan `PUBLIC_WEB_URL` di Railway, lalu deploy ulang BE.
2. Cek:
   - `https://<domain-railway>/api/v1/health` mengembalikan 200,
   - FE bisa masuk,
   - unggah foto bukti berhasil,
   - setelah redeploy BE, foto lama masih bisa dibuka (storage tersimpan).

## Sebelum production sungguhan
- Adapter WhatsApp asli menggantikan `mock` (PD-04), dan `DEMO_OTP_INBOX` / `VITE_DEMO_OTP_INBOX` dihapus.
- Storage S3-compatible (PD-05).
- `NODE_ENV=production`.
- Backup database Railway dijadwalkan.
