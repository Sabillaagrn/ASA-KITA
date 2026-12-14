# Backup & Restore

Target dari Task 04 (TD-29 / NFR-017): RPO ≤ 24 jam (dengan PITR, praktis < 5 menit), RTO ≤ 8 jam, retensi backup 35 hari, uji restore setiap 3 bulan.

> Status: **prosedur manual, belum diotomasi.** Penyedia cloud dan DB terkelola belum dipilih (PD-05). Belum ada job backup, belum ada pemantauan kegagalan backup, dan uji restore belum pernah dijalankan.

## Development (docker-compose)
```bash
# Backup (format custom, terkompresi)
docker compose exec -T db pg_dump -U "$DATABASE_USER" -d "$DATABASE_NAME" -Fc > backup-$(date +%Y%m%d).dump

# Restore ke database baru
docker compose exec -T db createdb -U "$DATABASE_USER" asa_kita_restore
docker compose exec -T db pg_restore -U "$DATABASE_USER" -d asa_kita_restore --no-owner < backup-YYYYMMDD.dump
```
Berkas `.dump` berisi PII terenkripsi beserta metadata. Simpan di luar repo. Jangan pernah commit berkas ini; `.gitignore` mengabaikan `*.dump` dan `backups/`, dan `secrets:check` menolak `*.dump`, `*.backup`, serta folder `backups/`.

## Production (rencana, menunggu PD-05)
1. DB terkelola: snapshot harian + PITR 7 hari, retensi 35 hari, region sama (Jakarta).
2. Object storage: versioning + replikasi lintas zona. Versi terhapus dibersihkan setelah 7 hari.
3. Kunci: `ENCRYPTION_KEY` (nanti KMS) **tidak boleh** dirotasi atau dihapus selama masih ada backup yang memakainya. Tanpa kunci, PII di backup tidak bisa dibaca. Ini disengaja (crypto-shredding), tetapi juga berarti kehilangan kunci sama dengan kehilangan data.
4. Uji restore setiap 3 bulan ke staging:
   - restore DB;
   - jalankan `npm run migration:status`;
   - smoke test `/api/v1/health`;
   - jalankan `POST /api/v1/admin/audit-integrity-checks`;
   - **replay penghapusan akun**: setiap `account_id` di `erasure_ledger` harus diproses ulang agar akun yang sudah dihapus setelah waktu backup tidak "hidup kembali" (TC-AUD-06).

## Celah yang diketahui
- Job replay `erasure_ledger` setelah restore **belum diimplementasikan**. Tabel dan pencatatannya sudah ada; proses replay-nya belum. Sampai job itu ada, langkah replay di atas harus dijalankan manual.
- Belum ada peringatan untuk backup yang gagal.
