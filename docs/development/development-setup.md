# Setup Development

Panduan ini untuk engineer yang menjalankan backend ASA KITA di laptop sendiri.

## Prasyarat
- Node.js 20 atau lebih baru (CI dan Docker memakai Node 22), npm 10.
- Docker Desktop untuk PostgreSQL 16. Bisa juga PostgreSQL 16 lokal.
- Git. Di Windows, Git Bash atau PowerShell sama-sama bisa dipakai.

## Langkah
```bash
npm ci
cp .env.example .env            # lalu isi nilai rahasia (lihat di bawah)
docker compose up -d db         # PostgreSQL 16 + volume pgdata + healthcheck
npm run migration:latest        # terapkan database/migrations/*.sql
SEED_PASSWORD='<sandi-dev-anda>' npm run seed   # data DUMMY (ditolak di production)
npm run dev                     # API di http://localhost:3000/api/v1, Swagger di /docs
npm run worker                  # (opsional) proses job pg-boss terpisah
```

### Mengisi `.env`
- `DATABASE_PASSWORD`: sandi development Anda sendiri, sama dengan `POSTGRES_PASSWORD` yang dipakai docker-compose. File `.env` dibaca oleh docker-compose.
- `SESSION_SECRET`, `ENCRYPTION_KEY`, `HMAC_KEY`: tiga kunci **berbeda**, masing-masing `openssl rand -hex 32`.
- `WHATSAPP_PROVIDER=mock`: kode OTP dicetak ke log server dengan nomor yang dimasking. Mode ini khusus development; validasi env menolaknya di production.
- `STORAGE_DRIVER=local`: berkas disimpan di `STORAGE_LOCAL_DIR`. Production wajib memakai `s3`.
- `DB_HOST_PORT` (opsional): port host PostgreSQL di docker-compose. Default 5432. Ubah bila port itu sudah terpakai, lalu sesuaikan `DATABASE_PORT`.

### Akun Admin pertama
Tidak ada akun Admin bawaan dan tidak ada endpoint HTTP untuk bootstrap. Jalankan:
```bash
npm run admin:bootstrap -- --admin1 "Nama Satu" "+62811..." --admin2 "Nama Dua" "+62812..."
```
Setiap Admin menerima OTP aktivasi (di mode mock: tercetak di log) lalu menetapkan sandinya sendiri lewat `POST /api/v1/auth/admin-activation`. Seed development juga membuat dua Admin dummy melalui jalur bootstrap yang sama. Sandi mereka adalah `SEED_PASSWORD`.

## Perintah harian
| Perintah | Fungsi |
|---|---|
| `npm run dev` | API dengan watch |
| `npm run worker` | worker pg-boss (job tenggat, outbox, retensi, verifikasi audit) |
| `npm run lint` / `npm run typecheck` | ESLint / `tsc --noEmit` |
| `npm test` | test unit (tanpa DB) |
| `npm run test:all` | semua test (butuh PostgreSQL; memakai DB `asa_kita_test`) |
| `npm run openapi:generate` | perbarui `docs/api/openapi.{json,yaml}`, matriks endpoint, katalog error |
| `npm run mock:api` | mock server dari OpenAPI (port 4010) untuk FE |
| `npm run secrets:check` | pindai rahasia yang tidak sengaja ter-commit |
| `npm run quality-gate` | seluruh gerbang kualitas berurutan |

## Masalah umum
- **`ECONNREFUSED 5432`**: container db belum sehat. Cek dengan `docker compose ps`, lalu cek `DATABASE_PORT`.
- **Migrasi gagal karena checksum**: berkas migrasi yang sudah diterapkan telah diubah. Jangan ubah migrasi lama; buat berkas migrasi baru.
- **Env ditolak saat start**: pesan zod menyebut variabel mana yang salah. Kunci harus 64 karakter hex.
