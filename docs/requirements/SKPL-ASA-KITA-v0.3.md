# Spesifikasi Kebutuhan Perangkat Lunak (SKPL)
# ASA KITA — Aksi Sosial dan Kemanusiaan Kita

**Versi 0.3: DRAF, MENUNGGU EVALUASI PM.** Dokumen ini **belum disetujui** PM. Selama belum ada persetujuan tertulis, SKPL v0.2 tetap menjadi acuan resmi. Isi v0.3 yang berbeda dari v0.2 adalah **usulan**.

| Versi | Tanggal | Perubahan | Status |
|---|---|---|---|
| 0.1 | 14 Des 2026 | Draf pertama | Diganti |
| 0.2 | 14 Des 2026 | Integrasi keputusan PM A1–A9, perbaikan temuan Task 02 | Acuan berlaku |
| 0.3 | 15 Des 2026 | Penyelarasan dengan implementasi backend Task 05; kriteria penerimaan dikaitkan ke test nyata; traceability FR → endpoint → test; daftar isu terbuka | **DRAF, menunggu evaluasi PM** |

**Cara membaca.** Bagian 1–15 mengikuti susunan v0.2. Bila tidak ada perubahan, bagian tersebut **merujuk** ke `docs/source/skpl-v0.2-asa-kita.md` dan tidak menyalin ulang isinya. Usulan perubahan ditandai **[Usulan v0.3]**. Bagian 16 (kriteria penerimaan) dan 17 (status implementasi & isu terbuka) adalah bagian baru.

---

## 1. Pendahuluan
Tetap seperti v0.2 §1: tujuan, ruang lingkup, definisi, dan referensi. Referensi tambahan:
- Task 04 (`docs/source/task-04-*.md`): arsitektur, desain DB, keamanan/RBAC, matching & pengiriman, state machine, kontrak API, traceability, register keputusan, strategi testing.
- Kontrak API hasil implementasi: `docs/api/openapi.yaml` (dihasilkan dari kode).
- Keputusan implementasi: `docs/architecture/decisions.md` (KI-01..KI-11).

Ruang lingkup tidak berubah. **Di luar MVP**: donasi uang, penggalangan dana, payment gateway, dan pemrosesan pembayaran. Sesuai NFR-025, implementasi tidak memiliki field atau endpoint pembayaran. Yang dicatat hanya pihak pembayar ongkir dan cara bayarnya.

## 2. Deskripsi Umum
Tetap seperti v0.2 §2. Peran: Donatur, CP (Utama/Operasional) atas nama organisasi penerima, dan Admin. Penerima adalah organisasi, bukan individu.

**[Usulan v0.3]** Penegasan arsitektur:
- Backend adalah modular monolith (NestJS) dengan satu API REST `/api/v1` dan satu proses worker untuk job terjadwal.
- Frontend (PWA) terpisah dan hanya berkomunikasi lewat API (NFR-018).

## 3. Keputusan yang Berlaku dan Aturan Bisnis
Tetap seperti v0.2 §3 (A1–A9, BR-01..BR-29). Aturan yang ditegakkan di tingkat DB atau transaksi:

| Aturan | Penegakan di implementasi |
|---|---|
| Metode 1 ongkir Rp0 butuh pernyataan Donatur; ongkir > 0 butuh rincian + persetujuan CP. Metode 2 dibayar organisasi; perubahan ongkir sebelum kirim butuh persetujuan ulang | Trigger DB I-3 `shipments_fee_guard` + service (diuji e2e langkah 10) |
| Alokasi ganda dicegah | Kunci baris + indeks unik parsial (diuji konkurensi e2e langkah 7) |
| Hak eksklusif CP Utama tidak dapat didelegasikan | `@Auth({primaryCp})`; izin delegasi hanya KELOLA_PENGAJUAN, KELOLA_PENERIMAAN, SETUJUI_ONGKIR |
| CP tidak pernah menerima identitas Donatur | `CpShipmentView` (diuji e2e langkah 11) |

**[Usulan v0.3] BR-14 (kuota) dipertegas:** pengecualian kuota darurat (FR-014) dipakai **otomatis** saat CP membuat pengajuan berikutnya, bila ada banding KEBUTUHAN_MENDESAK yang diterima dan belum terpakai. Satu banding berlaku untuk satu pengajuan tambahan.

## 4. Kebutuhan Fungsional
Daftar FR tetap seperti v0.2 §4. Status implementasi tiap FR ada di §13 dan §17.

**[Usulan v0.3]** Klarifikasi FR:
- **FR-003 / RD-15**: login hanya dengan No. WA + kata sandi. Desain Figma memuat opsi lain (email/Google). Opsi itu **tidak diimplementasikan**, dan Figma perlu diselaraskan (KI-03).
- **FR-061 / PD-06**: panjang OTP dapat dikonfigurasi (`OTP_DIGITS_DEFAULT`, `OTP_DIGITS_ADMIN`). Default keduanya **4**. Bila PD-06 disetujui, Admin dan reset sandi memakai 6 digit lewat konfigurasi, tanpa perubahan kode.
- **FR-055**: nama organisasi **tidak** ditampilkan di dasbor publik karena persetujuan organisasi untuk tampil belum dimodelkan (KI-10). Sel dengan nilai < 5 ditampilkan sebagai `"<5"` (NFR-007).
- **FR-127**: hibah makanan menjadi KEDALUWARSA saat sisa waktu layak < 2 jam. Diperiksa job `food.expire` setiap menit.
- **FR-049**: laporan KENDALA hanya dapat dibuat CP berizin KELOLA_PENERIMAAN saat pengiriman DIKIRIM, dan hanya satu laporan terbuka per pengiriman. Penyelesaian GAGAL menjalankan T-SHP-12. Penyelesaian DITERIMA menjalankan T-SHP-13.

## 5. Use Case
Tetap seperti v0.2 §5. Alur end-to-end UC hibah Metode 2 telah dijalankan otomatis (§16, AC-FLOW).

## 6. Hak Akses (RBAC)
Tetap seperti v0.2 §6. Implementasi:
- izin dievaluasi pada setiap permintaan (NFR-030);
- step-up OTP Admin ≤ 15 menit untuk tindakan berisiko;
- sesi Admin idle 30 menit;
- empat-mata (dua Admin berbeda) untuk izin Admin dan aktivasi konfigurasi skor.

**[Usulan v0.3]** Dengan tepat 2 Admin, permintaan empat-mata `BERI_IZIN` bisa **buntu**: pemohon tidak boleh menyetujui, dan Admin kedua mungkin justru subjeknya. Usulan: minimal **3 Admin aktif** sebelum production (melengkapi PD-03/RD-14).

## 7. Siklus Status
Tetap seperti v0.2 §7 (T-ACC, T-ORG, T-CP, T-DON, T-REQ, T-ITM, T-MAT, T-SHP, T-QUO, dan batas waktu TO-01..TO-12). Setiap transisi tercatat di `status_transitions` + audit.

Job tenggat yang sudah berjalan:
- T-MAT-04 (`match.expire`);
- T-QUO-04 + T-SHP-05/09 (`quote.expire`);
- T-ITM-08 (`food.expire`);
- T-CP-02 (`invite.expire`).

Yang belum: eskalasi TO-05 (FR-138), pengingat konfirmasi TO-06 (FR-135), kedaluwarsa permintaan Admin, dan tinjauan legal hold (§17).

## 8. Spesifikasi Skor & Matching
Tetap seperti v0.2 §8.
- Skor: S = 0,35U + 0,25K + 0,20L + 0,20P, dengan decimal.js HALF_UP. S_simpan 1 desimal, S_tampil 0 desimal (half-up).
- Filter E1–E8 diterapkan sebelum ranking.
- Ranking: S↓, jarak↑, first_verified_at↑, id↑.
- `ALGORITHM_VERSION = 'score-v1'`, dengan snapshot immutable.
- Golden test KU-1..KU-8 lulus (§16).

**[Usulan v0.3]** Memilih kandidat yang bukan peringkat 1 mewajibkan checklist CK-MAT-05 + `selectionReason`. Matching makanan mewajibkan CK-MAT-06.

## 9. Data, Visibilitas, dan Retensi
Tetap seperti v0.2 §9. Implementasi:
- PII dienkripsi per kolom (AES-256-GCM), No. WA dicari lewat blind index HMAC;
- berkas dienkripsi envelope dengan URL sementara;
- retensi KTP 30 hari setelah keputusan final, kecuali di bawah legal hold;
- notifikasi yang sudah dibaca dihapus setelah 180 hari;
- penghapusan akun memakai tombstone + crypto-shredding.

**[Usulan v0.3]** Titik mulai retensi KTP untuk keputusan DITOLAK masih menunggu PD-09. Saat ini retensi dihitung dari keputusan final.

## 10. Notifikasi, Audit, Data Sensitif, dan Daftar Periksa
Tetap seperti v0.2 §10.
- **Notifikasi**: notifikasi in-app + WhatsApp (sementara **mock**) dibuat lewat outbox transaksional dengan dedup.
- **Audit**: append-only, berantai hash, tanpa PII mentah (pseudonim). Catatan bebas disimpan di `change_history` yang dapat diredaksi.
- **Akses identitas Donatur**: wajib izin, tujuan, dan step-up. Setiap akses diaudit.

**[Usulan v0.3]** Web Push (FR-052) belum diimplementasikan. Hanya notifikasi in-app dan WhatsApp (mock) yang tersedia.

## 11. Antarmuka Eksternal
Tetap seperti v0.2 §11.

| Antarmuka | Status |
|---|---|
| WhatsApp Business | **Belum ada penyedia (PD-04/RD-12)**: mock |
| Object storage | S3-compatible (production) / lokal (development) |
| Kurir | Pemesanan dicatat manual; tidak ada integrasi API |
| Geocoding (FR-116) | Belum ada |

## 12. Kebutuhan Non-Fungsional
Tetap seperti v0.2 §12 (NFR-001..NFR-034). Status verifikasi per NFR ada di §16.3.

## 13. Matriks Keterlacakan
v0.2 §13 tetap berlaku untuk keterlacakan kebutuhan → sumber. **[Usulan v0.3]** Tambahan keterlacakan FR → endpoint → test:

| FR | Endpoint utama (`/api/v1`) | Test otomatis |
|---|---|---|
| FR-002, FR-008, FR-009, FR-061 | `POST /auth/register`, `POST /auth/otp/verify` | e2e auth-rbac: registrasi + OTP |
| FR-003, FR-137 | `POST /auth/login` | e2e auth-rbac: login salah/benar, login sebelum OTP |
| FR-004 | `POST /auth/password-reset/*` | — |
| FR-132, FR-070 | `GET/PATCH /me`, `POST /me/active-role`, `POST /me/phone-change` | sebagian (RBAC e2e) |
| FR-068 | `POST /me/deletion-request` | integration jobs: account.erase |
| FR-080, FR-084, FR-085 | `POST /organizations`, `/files/upload-intents`, `/organizations/current/submit` | e2e full-flow langkah 1 |
| FR-005, FR-027, FR-025 | `/admin/queues/{type}`, `/admin/subjects/{type}/{id}/checklist`, `…/decision` | e2e full-flow langkah 2, 4 |
| FR-026, FR-072 | `GET /files/{id}/view-url` | e2e full-flow langkah 3 (tanpa watermark) |
| FR-107, FR-118, FR-119, FR-108 | `/organizations/current/invitations`, `…/permissions`, `…/primary-transfer` | integration jobs: invite.expire (sisanya belum) |
| FR-087, FR-013, FR-015, FR-016 | `POST /aid-requests`, `/aid-requests/preview` | e2e full-flow langkah 4 |
| FR-014, FR-050, FR-074 | `POST /appeals`, `/admin/appeals/{id}/claim`, `…/decision` | e2e support: Banding |
| FR-017 | `GET /aid-requests/{id}`, `/admin/change-history/{id}` | unit display-step; e2e full-flow langkah 17 |
| FR-020, FR-021, FR-024, FR-090 | `POST/PUT /donations`, `…/withdraw` | e2e full-flow langkah 5 |
| FR-029, FR-121, FR-031 | `POST /admin/candidate-runs` | unit scoring KU-1..KU-8; e2e full-flow langkah 6 |
| FR-060, FR-110 | `/admin/config-versions*`, `/admin/aid-requests/{id}/calibration`, `/admin/score-replays` | — |
| FR-066, FR-103, FR-111 | `POST /admin/matches` | e2e full-flow langkah 7 (konkurensi) |
| FR-035, FR-036, FR-037, FR-041 | `GET /donor/matches`, `…/approve`, `…/reject` | e2e full-flow langkah 8 |
| FR-038, FR-033 | (job `match.expire`) | integration jobs: match.expire |
| FR-092, FR-093, FR-094, FR-113 | `PUT /admin/shipments/{id}/method2-details`, `…/quotes/{quoteId}/approve` | e2e full-flow langkah 9, 12; integration quote.expire |
| FR-091 | `PUT /donor/shipments/{id}/method1-details` | — (Metode 1 belum diuji) |
| FR-124 | `POST /admin/shipments/{id}/booking`, `/shipments/{id}/org-booking` | e2e full-flow langkah 13 |
| FR-043, FR-097 | `POST /shipments/{id}/dispatch` | e2e full-flow langkah 14 |
| FR-136 | `GET /shipments/{id}` (CpShipmentView), `/admin/donors/{id}/identity` | e2e full-flow langkah 11; e2e support: identitas Donatur |
| FR-045, FR-046 | `POST /shipments/{id}/receipt`, `/admin/shipments/{id}/complete` | e2e full-flow langkah 15–16 |
| FR-049, FR-051 | `POST /reports`, `/admin/reports/{id}/resolve` | e2e support: Laporan |
| FR-127 | (job `food.expire`) | integration jobs: food.expire |
| FR-052, FR-053, FR-019 | `GET /notifications`, `…/{id}/read` | e2e support: Notifikasi + outbox |
| FR-054, FR-073, FR-130 | `/admin/audit-log`, `/admin/audit-integrity-checks` | unit + integration audit-chain; e2e support: Audit |
| FR-128, FR-129 | `/admin/legal-holds*` (job `retention.run`) | e2e support: Legal hold; integration retention.run |
| FR-055 | `GET /public/metrics` | e2e support: Dasbor publik |
| FR-030, FR-077 | `GET /admin/kpis`, `GET /admin/search` | e2e support: KPI, pencarian |
| FR-131 | `/admin/admins`, `/admin/admin-requests*` | e2e auth-rbac (step-up), sebagian |

Matriks endpoint lengkap (128 operasi) ada di `docs/api/api-endpoint-matrix.md`. Kolom "Kebutuhan" di sana diambil dari kode.

## 14. Nilai Bawaan dan Keputusan Residual
Tetap seperti v0.2 §14 (RD-01..RD-23). Semua nilai bawaan dimuat sebagai konfigurasi versi 1 (migrasi 0002). Nilai-nilai itu **belum ditinjau PM** (prasyarat production, §17.3).

## 15. Lampiran: Alias, Penggabungan, dan Kebutuhan yang Dikeluarkan
Tetap seperti v0.2 §15.

---

## 16. Kriteria Penerimaan (baru)

Kriteria penerimaan yang dikaitkan ke test otomatis yang **benar-benar dijalankan**. Jumlah lulus/gagal terbaru ada di `docs/development/IMPLEMENTATION-PROGRESS.md`. Jalankan ulang dengan `npm run test:all`.

### 16.1 Kriteria fungsional
| ID | Kriteria | Bukti |
|---|---|---|
| AC-AUTH-01 | Registrasi → OTP (tidak ada di respons) → akun AKTIF; OTP sekali pakai; nomor ganda 409 tanpa membocorkan pemilik | e2e auth-rbac "registrasi + OTP" |
| AC-AUTH-02 | Tanpa sesi 401; peran salah 403; Admin wajib step-up; token lama dicabut setelah step-up | e2e auth-rbac "RBAC" |
| AC-AUTH-03 | POST tanpa Idempotency-Key 400; replay mengembalikan respons identik; body berbeda 422 | e2e auth-rbac "Idempotency-Key" |
| AC-FLOW | Alur hibah Metode 2 dari pendaftaran organisasi sampai SELESAI; pengajuan TERPENUHI; sisa hibah benar (KU-5) | e2e full-flow langkah 1–17 |
| AC-MAT-01 | Skor sesuai golden KU-1..KU-8 dan contoh §8.4; deterministik | unit scoring |
| AC-MAT-02 | Filter E1–E8 dan urutan ranking sesuai §8 | unit haversine-filters-rank |
| AC-MAT-03 | Dua permintaan matching paralel untuk pasangan yang sama → tepat satu berhasil | e2e full-flow langkah 7 |
| AC-SHP-01 | Pengiriman berongkir tidak bisa maju tanpa penawaran DISETUJUI (I-3) | e2e full-flow langkah 10 |
| AC-PRIV-01 | Respons CP tidak memuat identitas/kontak/alamat/ID Donatur | e2e full-flow langkah 11 |
| AC-PRIV-02 | Akses KTP dan identitas Donatur butuh izin + tujuan (+ step-up), dan diaudit | e2e full-flow langkah 3; e2e support "Audit & privasi Admin" |
| AC-AUD-01 | Audit append-only; rantai hash valid untuk penulisan paralel; perusakan terdeteksi pada baris tepatnya | integration audit-chain |
| AC-JOB-01 | Tenggat matching, penawaran, makanan, dan undangan diproses idempoten; tidak ganda bila paralel | integration jobs |
| AC-RET-01 | KTP dihapus 30 hari setelah keputusan final, kecuali di bawah legal hold | integration jobs retention.run |
| AC-APL-01 | Banding: pemutus awal tidak boleh meninjau; tenggat 30 hari; diterima → transisi pemulihan | e2e support "Banding" |
| AC-PUB-01 | Dasbor publik tanpa nama organisasi; sel < 5 → `"<5"`; cache 1 jam | e2e support "Dasbor publik" |

### 16.2 Kriteria yang belum punya test otomatis
- Metode 1 (pernyataan Rp0 dan penawaran oleh Donatur).
- Revisi ongkir sebelum kirim (FR-095).
- Pembatalan oleh Donatur.
- Konfigurasi skor berversi, replay skor, dan kalibrasi.
- Alih CP Utama, izin CP, dan penonaktifan CP.
- Reset sandi dan ganti nomor.
- Penangguhan, tanda, dan bias (FR-039/040).
- Kinerja (NFR-012), uptime, Lighthouse, dan aksesibilitas (bagian FE).

### 16.3 Status NFR (ringkas)
| NFR | Status |
|---|---|
| NFR-002, 003 (sebagian), 006, 008, 009 (sebagian), 010, 026, 029, 031 (sebagian), 033 (sebagian), 034 | Ada + diuji otomatis |
| NFR-004 | Ada kecuali watermark |
| NFR-005, 027, 028, 030 | Ada, belum diuji lengkap |
| NFR-007 | Ada + diuji (ambang 5) |
| NFR-016 | Job berjalan; retry dari pg-boss; belum diuji dalam kondisi beban |
| NFR-017 | Prosedur manual; belum diuji (PD-05) |
| NFR-001, 011–015, 020–024 | Tanggung jawab infrastruktur/FE; belum diverifikasi |
| NFR-032 | Job harian ada; pemantauan keterlambatan belum ada |

---

## 17. Status Implementasi dan Isu Terbuka (baru)

### 17.1 Belum diimplementasikan
| Kebutuhan | Keterangan |
|---|---|
| FR-138, FR-135 | Eskalasi rincian pengiriman (TO-05) dan pengingat/eskalasi konfirmasi (TO-06); antrean eskalasi Admin |
| FR-058, FR-059, FR-062/063 (CRUD), FR-075, FR-076 | Pengelolaan relawan, mitra pendukung, kata terlarang, dan kecamatan oleh Admin (data saat ini dari migrasi/seed) |
| FR-116 | Kecamatan dari lokasi perangkat |
| FR-052 (Web Push) | Hanya in-app + WhatsApp mock |
| FR-072 (watermark) | Pratinjau berkas Admin tanpa watermark |
| FR-078, FR-056 | Tren mingguan dan indikator S2 |
| FR-128 (tinjauan) | Job tinjauan legal hold; sebagai gantinya tersedia flag `reviewOverdue` |
| Replay `erasure_ledger` | Penghapusan ulang setelah restore backup (TC-AUD-06) |

### 17.2 Deviasi dari Task 04
Rincian ada di `docs/architecture/decisions.md`:
- Versi pustaka diturunkan (KI-01).
- Kunci enkripsi dari env, bukan KMS (KI-04).
- Integration test memakai PostgreSQL lokal/CI service, bukan Testcontainers.
- Cek integritas audit dilakukan pada satu segmen.
- Job tertentu belum ada (KI-07).

### 17.3 Keputusan yang dibutuhkan dari PM
| ID | Pertanyaan | Memblokir |
|---|---|---|
| PD-01 | Metode 1 kurir pihak ketiga tanpa ongkir: cukup pernyataan Donatur, atau selalu penawaran Rp0? (implementasi: pernyataan Donatur) | Tidak |
| PD-02 | Step-up OTP Admin wajib (implementasi: aktif) | Tidak |
| PD-03 | Prosedur bootstrap + **minimal 3 Admin** | **Ya, production** |
| PD-04 | Penyedia WhatsApp Business + anggaran | **Ya: autentikasi production** |
| PD-05 | Penyedia cloud + region Jakarta + KMS | **Ya: deployment** |
| PD-06 | OTP 6 digit untuk Admin dan reset sandi (implementasi: dapat dikonfigurasi, default 4) | Tidak |
| PD-07 | Ubah field inti hibah TERVERIFIKASI → verifikasi ulang (implementasi: ya) | Tidak |
| PD-08 | Aktivasi konfigurasi oleh Admin kedua (implementasi: ya) | Tidak |
| PD-09 | Titik mulai retensi KTP saat DITOLAK | Tidak (butuh validasi hukum) |
| PD-10 | Penerimaan kurang dari alokasi | Tidak |
| PD-11 | Anggaran uji penetrasi | Ya, sebelum uji coba publik |
| Baru | Persetujuan organisasi untuk tampil di dasbor publik (FR-055) | Tidak |
| Baru | Penyelarasan Figma dengan RD-15 (login No. WA saja) dan daftar layar SC-01..SC-27 yang belum ada di dokumen sumber | Tidak (FE) |
| Baru | Peninjauan nilai bawaan RD-01..RD-08 sebagai konfigurasi versi 1 | Ya, production |

### 17.4 Persetujuan
| Peran | Nama | Keputusan | Tanggal |
|---|---|---|---|
| PM | — | **Belum dievaluasi** | — |
