# Berkontribusi ke ASA KITA Backend

1. Baca [README.md](README.md), [SKPL v0.3](docs/requirements/SKPL-ASA-KITA-v0.3.md) (aturan bisnis yang wajib dijaga), dan [docs/development/development-setup.md](docs/development/development-setup.md).
2. Buat branch `feature/<ringkas>` atau `fix/<ringkas>` dari `develop` ([git-workflow](docs/development/git-workflow.md)).
3. Ikuti konvensi kode:
   - Respons memakai envelope `{success,data,meta}`. Error dilempar sebagai `AppError(code, …)` dengan kode dari `src/common/errors/error-catalog.ts`.
   - Setiap endpoint diberi `@ApiDoc({...})` + `@Auth({...})` (atau `@Public()`). Isi `implStatus` dengan jujur: `implemented`, `partial`, `mock-only`, atau `not-implemented`.
   - DTO divalidasi dengan class-validator. POST terautentikasi wajib `Idempotency-Key`. Pembaruan memakai `version` optimistik (`assertVersion`).
   - Perubahan status dilakukan lewat `TransitionsService.record`. Notifikasi dibuat lewat `OutboxService.emit` di transaksi yang sama. Ikuti urutan kunci baku ([database-guide](docs/development/database-guide.md)).
   - Perubahan skema dibuat sebagai migrasi SQL **baru**, lalu jalankan `npm run db:types`.
4. Tambah atau ubah test ([testing-guide](docs/development/testing-guide.md)). Jangan pernah melaporkan test lulus sebelum dijalankan.
5. Bila API berubah, jalankan `npm run openapi:generate`, commit hasil di `docs/api/`, dan catat perubahannya di [docs/api/api-changelog.md](docs/api/api-changelog.md).
6. Jalankan `npm run quality-gate`.
7. Commit dengan pesan Conventional Commits, lalu ajukan merge ke `develop`.

Hal yang tidak boleh dilakukan:
- Commit `.env`, kredensial, atau dump DB.
- Menambah akun atau sandi bawaan yang bisa dipakai di production.
- Menambah fitur donasi uang atau pemrosesan pembayaran (di luar MVP).
- Memberi CP akses ke identitas Donatur.
