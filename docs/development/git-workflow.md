# Alur Git

## Branch
- `main`: rilis. Hanya menerima merge dari `develop` lewat review.
- `develop`: integrasi. Semua fitur di-merge ke sini.
- `feature/<ringkas>`: satu fase atau fitur, misalnya `feature/testing-seed`. Branch dibuat dari `develop`.
- `fix/<ringkas>`: perbaikan bug.

## Commit
- Gunakan [Conventional Commits](https://www.conventionalcommits.org/): `feat(scope): …`, `fix(scope): …`, `test: …`, `docs: …`, `build(infra): …`, `refactor: …`, `chore: …`.
- Satu commit untuk satu fase atau satu perubahan logis. Pesan boleh berbahasa Indonesia.
- Commit hanya kode yang lolos `npm run lint` dan `npm run typecheck`. Untuk perubahan perilaku, jalankan juga test yang relevan.

## Aturan keras
- Jangan commit `.env`, kredensial, `dist/`, `node_modules/`, `coverage/`, atau berkas unggahan. `npm run secrets:check` dan CI memeriksa ini.
- Jangan force push dan jangan hapus branch bersama.
- Jangan push tanpa URL remote yang sah dan izin pemilik repo.
- Jangan ubah migrasi SQL yang sudah diterapkan. Buat migrasi baru.
- Tidak ada deploy otomatis ke production dari CI.

## Merge
```bash
git checkout develop
git merge --no-ff feature/<nama> -m "merge: feature/<nama> ke develop"
```
Sebelum merge, CI (`.github/workflows/ci.yml`) harus hijau, atau `npm run quality-gate` lolos secara lokal.
