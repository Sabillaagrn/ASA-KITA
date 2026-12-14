# Task 04 — Strategi Testing dan Deployment

| Item | Nilai |
|---|---|
| Versi | 0.1 (rancangan) |
| Dasar | SKPL v0.2 kriteria penerimaan §4, kasus uji §8.7, NFR §12; dokumen Task 04 lainnya |

---

## 1. Piramida pengujian

| Level | Cakupan | Alat (usulan) | Kapan |
|---|---|---|---|
| Unit | Fungsi murni: skor, filter, peringkat, `displayStep`, validasi DTO, policy | Vitest/Jest | Setiap commit |
| Integration | Service + PostgreSQL nyata (Testcontainers): transisi, constraint, trigger, job | Testcontainers | Setiap commit |
| API / kontrak | Endpoint HTTP lengkap, skema respons per audiens, error | Supertest + validasi skema OpenAPI | Setiap commit |
| Otorisasi | Matriks peran × endpoint (positif & negatif) | Tabel uji dihasilkan dari registri policy | Setiap commit |
| State transition | Semua transisi diizinkan & ditolak per objek; invarian lintas objek | Uji berbasis tabel + property-based (fast-check) | Setiap commit |
| Matching | Golden test KU-1..KU-8 + property (determinisme) | Unit + integration | Setiap commit |
| Concurrency | Skenario §6.2 dokumen matching | Integration dengan transaksi paralel | Setiap commit (subset), nightly (penuh) |
| Security | SAST, dependency scan, secret scan, DAST dasar, uji kebocoran data | CodeQL/Semgrep, npm audit/OSV, gitleaks, OWASP ZAP | CI + sebelum rilis |
| Performa | NFR-012 (p95), NFR-011 | k6, Lighthouse | Sebelum rilis staging → produksi |
| Pemulihan | Restore backup ke staging | Prosedur terdokumentasi | Tiap 3 bulan (NFR-017) |

Target cakupan: 90% baris untuk modul `scoring`, `shipping`, `matching`, policy; 75% keseluruhan. Cakupan bukan tujuan utama; daftar uji wajib di §3 lebih penting.

## 2. Data uji
- Seed sintetis: 3 kecamatan uji, 8 kategori organisasi, 20 item katalog, 5 Donatur, 6 organisasi (dengan CP Utama dan CP Operasional dengan kombinasi izin), Admin A/B/C.
- **Tidak** memakai data produksi di staging/dev. No. WA uji memakai rentang khusus; adapter WhatsApp `Fake`.
- `Clock` palsu untuk menguji tenggat tanpa menunggu.

## 3. Test case kritis

### 3.1 Otorisasi & delegasi CP
| ID | Diberikan | Ketika | Maka |
|---|---|---|---|
| TC-AUTH-01 | CP Operasional tanpa izin | `POST /aid-requests` | 403 `PERMISSION_REQUIRED`; tidak ada baris baru |
| TC-AUTH-02 | CP Operasional dengan `KELOLA_PENGAJUAN` | `PUT .../permissions` untuk dirinya | 403 (hanya CP Utama) |
| TC-AUTH-03 | CP Operasional dengan semua izin | `PATCH /organizations/current` | 403 (hak eksklusif) |
| TC-AUTH-04 | CP Utama mencabut `SETUJUI_ONGKIR` dari CP X | CP X menyetujui quote pada permintaan berikutnya | 403 (NFR-030) |
| TC-AUTH-05 | CP organisasi A | `GET /shipments/{id}` milik organisasi B | 404 |
| TC-AUTH-06 | Klien mengirim `organizationId` lain di body | Membuat pengajuan | Diabaikan; organisasi dari sesi |
| TC-AUTH-07 | Admin A mengajukan Admin baru | Admin A menyetujui permintaannya sendiri | 403; status tetap MENUNGGU_PERSETUJUAN |
| TC-AUTH-08 | Admin tanpa `AKSES_DOKUMEN` | Minta URL KTP | 403 |
| TC-AUTH-09 | Admin yang No. WA-nya CP organisasi X | Memverifikasi organisasi X | 403 `CONFLICT_OF_INTEREST` |
| TC-AUTH-10 | Setiap route terdaftar | Startup | Gagal bila ada route tanpa policy |
| TC-AUTH-11 | Alih CP Utama ke CP Operasional TERVERIFIKASI | Transaksi selesai | Tepat 1 PRIMARY; CP Utama lama OPERATIONAL tanpa izin |

### 3.2 Kebocoran data Donatur
| ID | Diberikan | Ketika | Maka |
|---|---|---|---|
| TC-PRIV-01 | Donatur anonim, matching disetujui | CP memanggil semua endpoint CP (daftar dari registri) | Respons tidak memuat nama asli, No. WA, email, alamat jemput, id akun Donatur (pemindaian pola + daftar field) |
| TC-PRIV-02 | Donatur tidak anonim | CP melihat pengiriman | Hanya `displayName`; tetap tanpa kontak |
| TC-PRIV-03 | Donatur mengubah anonim → tidak anonim setelah persetujuan | CP melihat matching lama | Tetap "Donatur Anonim" |
| TC-PRIV-04 | Notifikasi/WA ke CP untuk Donatur anonim | Template dirender | Tidak memuat identitas |
| TC-PRIV-05 | Metode 2 | Donatur menyetujui | Respons tidak memuat nama/alamat organisasi/CP |
| TC-PRIV-06 | URL berkas dibuat | Dipakai setelah 5 menit | 403/410 |
| TC-PRIV-07 | Audit log uji setelah 1.000 operasi | Dipindai | Tidak ada pola No. WA, NIK 16 digit, email, token (NFR-031) |

### 3.3 State transition & invarian
| ID | Diberikan | Ketika | Maka |
|---|---|---|---|
| TC-SM-01 | Shipment MENUNGGU_PERSETUJUAN_ONGKIR | Dispatch | 409 `TRANSITION_NOT_ALLOWED` |
| TC-SM-02 | Shipment KURIR_DIPESAN, approved 25.000 | Admin catat aktual 25.001 | MENUNGGU_PERSETUJUAN_ULANG; quote lama DIGANTIKAN |
| TC-SM-03 | Revisi ditolak CP | — | MENUNGGU_RINCIAN; dispatch ditolak; quote revisi tidak dapat disetujui lagi |
| TC-SM-04 | Shipment DIKIRIM | Donatur/Admin batal | 409 |
| TC-SM-05 | Pengiriman SELESAI, alokasi 20 dari kebutuhan 50 | — | Pengajuan TERVERIFIKASI sisa 30; match TUNTAS; hibah sesuai sisa |
| TC-SM-06 | Pengiriman GAGAL, barang masih ada | — | Match DIBATALKAN; pengajuan & hibah TERVERIFIKASI |
| TC-SM-07 | Hibah makanan, `best_before` 1 jam 59 menit lagi, shipment SIAP_DIKIRIM | Job `food.expire` | Hibah KEDALUWARSA, shipment DIBATALKAN, match DIBATALKAN, pengajuan TERVERIFIKASI |
| TC-SM-08 | Organisasi ditangguhkan dengan match DICOCOKKAN dan shipment SIAP_DIKIRIM | — | Match DICOCOKKAN dibatalkan; shipment diberi flag DITAHAN; dispatch 423 |
| TC-SM-09 | Property test: urutan acak 200 transisi valid/invalid pada data uji | Setelah setiap langkah | Query invarian I-1..I-8 mengembalikan 0 pelanggaran |
| TC-SM-10 | CP Utama ditolak | Admin memverifikasi organisasi | 422 `PRIMARY_CP_NOT_VERIFIED` (BR-19) |
| TC-SM-11 | Akun dengan shipment aktif | Minta hapus akun | 409 `ACTIVE_TRANSACTIONS` |

### 3.4 Matching
| ID | Uji |
|---|---|
| TC-MAT-01..08 | KU-1..KU-8 SKPL §8.7 menghasilkan nilai persis (string desimal) |
| TC-MAT-09 | Property: untuk input acak, dua evaluasi dengan input & t sama → urutan dan nilai identik |
| TC-MAT-10 | Property: S selalu 0–100; menaikkan U (lainnya tetap) tidak pernah menurunkan S |
| TC-MAT-11 | Replay snapshot (`/admin/score-replays`) identik untuk 100 snapshot acak |
| TC-MAT-12 | Konfigurasi bobot jumlah 0,99 ditolak 422 |
| TC-MAT-13 | Kandidat run > 15 menit → konfirmasi matching 410 |
| TC-MAT-14 | Pasangan ditolak Donatur 10 hari lalu tidak muncul (E8) |

### 3.5 Konkurensi
| ID | Skenario | Hasil wajib |
|---|---|---|
| TC-CON-01 | 10 permintaan paralel membuat matching untuk pengajuan yang sama dari 10 hibah | Tepat 1 sukses, 9 `409` |
| TC-CON-02 | 2 CP menyetujui dan menolak quote bersamaan (100 ulangan) | Tepat 1 keputusan; status shipment konsisten dengan keputusan itu |
| TC-CON-03 | Donatur menyetujui pada detik tenggat bersamaan job kedaluwarsa | Tepat satu hasil; tidak ada shipment untuk match KEDALUWARSA |
| TC-CON-04 | 2 pengajuan paralel dengan sisa kuota 1 | 1 sukses, 1 `QUOTA_EXCEEDED` |
| TC-CON-05 | Permintaan sama dikirim 3× dengan Idempotency-Key sama | 1 objek, 3 respons identik |
| TC-CON-06 | Dua worker job berjalan paralel | Tidak ada transisi ganda (SKIP LOCKED) |

### 3.6 Audit, penghapusan, legal hold
| ID | Uji |
|---|---|
| TC-AUD-01 | Ubah satu byte entri audit langsung di DB (peran superuser uji) → `audit.verify` gagal di entri itu |
| TC-AUD-02 | Peran aplikasi mencoba UPDATE/DELETE audit_log → ditolak |
| TC-AUD-03 | Hapus akun → pseudonim terhapus; rantai audit tetap valid; riwayat perubahan subjek terredaksi; transaksi tetap ada dengan tombstone |
| TC-AUD-04 | Akun di bawah legal hold → penghapusan ditunda; setelah hold dicabut, dihapus pada job berikutnya |
| TC-AUD-05 | Berkas KTP melewati retensi → objek & DEK terhapus, `RETENTION_DELETED` tercatat |
| TC-AUD-06 | Restore backup lama di staging → job replay penghapusan menghapus ulang akun di `erasure_ledger` |

### 3.7 Bootstrap Admin
| ID | Uji |
|---|---|
| TC-BOOT-01 | Bootstrap pertama membuat 2 Admin, lalu terkunci; menjalankan ulang ditolak |
| TC-BOOT-02 | Mencabut izin `KELOLA_ADMIN` yang menyisakan 1 Admin → 409 |
| TC-BOOT-03 | Tidak ada route HTTP yang memanggil service bootstrap (uji registri route) |

## 4. Uji keamanan
- SAST & secret scanning di setiap PR; dependency scan harian.
- DAST (ZAP baseline) terhadap staging sebelum setiap rilis.
- Uji penetrasi eksternal sebelum peluncuran uji coba publik (rekomendasi; anggaran PD-11).
- Uji rate limit: OTP ke-6 dalam satu jam → 429.
- Uji header keamanan & CORS.

## 5. Logging & monitoring

| Aspek | Rancangan |
|---|---|
| Log aplikasi | JSON terstruktur, `requestId`, tanpa PII (redaksi otomatis), simpan 30 hari |
| Metrik | Latensi p50/p95 per endpoint, error rate, antrean job, umur outbox, kegagalan WA, ukuran antrean verifikasi, item lewat SLA |
| Peringatan | p95 > target 15 menit; error 5xx > 2%; job batas waktu tertunda > 5 menit; kegagalan `audit.verify`; pelanggaran invarian > 0; kegagalan backup |
| Tracing | OpenTelemetry (opsional di MVP) |
| Audit keamanan | Dasbor akses identitas Donatur & dokumen per Admin, anomali (> 60 akses/jam) |

## 6. Backup & recovery
- DB terkelola: snapshot harian + PITR 7 hari; retensi backup 35 hari (TD-29). RPO ≤ 24 jam (praktis < 5 menit dengan PITR), RTO ≤ 8 jam.
- Bucket: versioning + replikasi lintas zona; versi terhapus dibersihkan 7 hari (crypto-shredding tetap efektif karena DEK dihapus di DB).
- Kunci KMS: tidak dihapus selama backup yang memakainya masih ada.
- Uji restore tiap 3 bulan ke staging, termasuk job replay penghapusan.

## 7. Deployment

| Environment | Infrastruktur | Rilis | Data |
|---|---|---|---|
| Development | Docker Compose lokal (API, worker, PostgreSQL, MinIO) | — | Seed sintetis |
| Staging | Sama dengan produksi, ukuran kecil, region sama | Otomatis dari branch utama setelah CI hijau | Sintetis |
| Production | 2 instance API + 1 worker, DB terkelola HA, object storage, KMS, region Jakarta (PD-05) | Manual dengan persetujuan; blue-green atau rolling; migrasi DB backward-compatible (expand → migrate → contract) | Nyata |

Pipeline CI/CD: lint → unit → integration (Testcontainers) → kontrak API & otorisasi → build image → scan image → deploy staging → uji smoke & DAST → persetujuan rilis → produksi → smoke → pemantauan 30 menit. Rollback: versi image sebelumnya; migrasi bersifat expand-only sehingga rollback aplikasi aman.

Prasyarat sebelum produksi:
1. PD-04 (WhatsApp) dan PD-05 (cloud) diputuskan, kredensial sah tersedia.
2. Validasi hukum retensi (RD-10, RD-13).
3. Minimal 2 Admin di-bootstrap (RD-14).
4. Konfigurasi versi 1 ditinjau PM (RD-01..RD-08).
5. Uji penetrasi (rekomendasi).
