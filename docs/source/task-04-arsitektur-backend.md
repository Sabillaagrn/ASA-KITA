# Task 04 — Arsitektur Backend ASA KITA

| Item | Nilai |
|---|---|
| Versi | 0.1 (rancangan, menunggu evaluasi PM) |
| Tanggal | 14 Desember 2026 |
| Dasar | SKPL v0.2 (`skpl-v0.2-asa-kita.md`), keputusan PM A1–A9, register residual RD-01..RD-23, proposal S2 §5 |
| Status | Rancangan. Belum ada kode, migrasi, repositori, atau proyek yang dibuat |

Rujukan keputusan teknis ditulis **TD-xx**, keputusan yang perlu PM **PD-xx**, dan isu **TI-xx**. Semuanya ada di `task-04-register-keputusan-teknis.md`.

---

## 1. Ringkasan rekomendasi

**Modular monolith** (satu aplikasi backend, satu basis data) dengan batas modul yang tegas, ditambah satu proses **worker** untuk job terjadwal dan pengiriman notifikasi. Rekomendasi stack berada di dalam pilihan yang sudah disebut proposal (S2 §5: Node.js/Express atau Laravel; PostgreSQL atau MySQL):

| Lapisan | Pilihan | Alasan singkat | TD |
|---|---|---|---|
| Bahasa & runtime | **TypeScript** di **Node.js LTS** | Ada di opsi proposal; satu bahasa dengan frontend PWA (React/Vue); tipe statis mengurangi bug pada state machine dan proyeksi data | TD-01 |
| Framework HTTP | **NestJS** (adapter Express) | Tetap berbasis Express seperti proposal, tetapi menyediakan modul, dependency injection, guard, dan pipe validasi yang cocok untuk modular monolith dan otorisasi berlapis | TD-02 |
| Basis data | **PostgreSQL 16** | `numeric` presisi tepat untuk skor (A6), row lock `SELECT … FOR UPDATE`, partial unique index untuk mencegah matching ganda, `jsonb` untuk snapshot, constraint `CHECK` untuk invarian | TD-03 |
| Akses data | **Kysely** (query builder bertipe) + migrasi SQL eksplisit | Kontrol penuh atas SQL (lock, partial index, trigger audit) tanpa "magic" ORM; tetap bertipe | TD-04 |
| Aritmetika skor | **decimal.js** di aplikasi + `numeric` di DB | Menghindari floating point (BR-25, NFR-029) | TD-05 |
| Antrean job | **pg-boss** (job queue di PostgreSQL) | Tidak menambah infrastruktur (Redis) untuk MVP; job transaksional bersama data | TD-06 |
| Penyimpanan berkas | **Object storage kompatibel S3** dengan enkripsi sisi server + **envelope encryption** aplikasi untuk dokumen identitas | URL bertanda tangan sementara (TO-12), terpisah dari DB | TD-07 |
| Pengelolaan kunci | **KMS** penyedia cloud | Kunci enkripsi tidak disimpan di kode atau DB | TD-08 |
| Autentikasi | Token sesi **opaque** di DB (bukan JWT berumur panjang) | Pencabutan sesi dan izin langsung berlaku (NFR-030, FR-004) | TD-09 |
| Notifikasi | Pola **outbox** + adapter WhatsApp & Web Push | Notifikasi tidak hilang bila transaksi sukses; penyedia dapat diganti (RD-12) | TD-10 |
| Hosting | Container (Docker) di cloud region **Jakarta**; DB terkelola | Latensi rendah, data di Indonesia; memudahkan kepatuhan PDP (perlu konfirmasi, PD-05) | TD-11 |

Tidak ada teknologi yang dipilih hanya karena populer: microservices, event bus terpisah, GraphQL, NoSQL, dan Redis **tidak** dipakai di MVP karena beban operasional tidak sebanding dengan skala satu wilayah uji coba (NFR-012: 50 pengguna bersamaan).

## 2. Diagram konteks

```mermaid
flowchart LR
  subgraph Klien
    PWA[PWA Donatur / CP]
    ADM[PWA Admin]
  end
  subgraph Backend["Backend ASA KITA (modular monolith)"]
    API[API HTTP - NestJS]
    WRK[Worker - pg-boss]
  end
  DB[(PostgreSQL)]
  OBJ[(Object storage S3)]
  KMS[KMS]
  WA[Penyedia WhatsApp - adapter]
  PUSH[Web Push - VAPID/FCM]
  GEO[Geocoding - opsional]
  PWA -->|HTTPS REST| API
  ADM -->|HTTPS REST| API
  API --> DB
  WRK --> DB
  API -->|presigned URL| OBJ
  API --> KMS
  WRK --> WA
  WRK --> PUSH
  API -.-> GEO
  PWA -->|unggah/unduh via URL bertanda tangan| OBJ
```

Tidak ada integrasi pembayaran dan tidak ada integrasi API kurir (A9, SKPL §11.2).

## 3. Struktur modul

Modul mengikuti M01–M16 SKPL, digabung bila tanggung jawabnya sangat dekat. Setiap modul memiliki tabelnya sendiri; modul lain hanya membaca/mengubah lewat **service publik** modul pemilik, bukan langsung ke tabel.

| Modul kode | Modul SKPL | Tanggung jawab | Tabel milik |
|---|---|---|---|
| `identity` | M01, M16 | Registrasi, OTP, login, sesi, peran aktif, consent, profil, hapus akun | accounts, otp_challenges, sessions, consents, pseudonyms (bersama `audit`) |
| `admin-governance` | M01 (FR-131) | Akun Admin, izin khusus, permintaan dua Admin, bootstrap, deklarasi konflik | admin_profiles, admin_permissions, admin_requests, admin_conflict_declarations |
| `organization` | M02 | Organisasi, keanggotaan CP, undangan, izin CP, alih CP Utama, deteksi duplikat, nonaktif | organizations, cp_memberships, cp_permissions, org_duplicate_candidates |
| `verification` | M03 | Antrean verifikasi, daftar periksa, keputusan, verifikasi lapangan, penandaan, penangguhan | checklist_results, verification_decisions, field_visits, flags |
| `donor` | M01/M05 | Profil Donatur, status verifikasi Donatur, anonimitas | donor_profiles |
| `aid-request` | M04 | Pengajuan, kuota, revisi, batal, pemenuhan | aid_requests |
| `donation` | M05 | Hibah barang/makanan, tarik, kedaluwarsa | donations |
| `scoring` | M06 | Perhitungan skor, snapshot, kalibrasi, konfigurasi berversi | config_versions, score_snapshots |
| `matching` | M07 | Kandidat, filter, peringkat, matching, respons Donatur, alokasi | candidate_runs, candidate_entries, matches |
| `shipping` | M08, M09 | Pengiriman, penawaran ongkir, pemesanan kurir, dispatch, konfirmasi, selesai, gagal, batal | shipments, shipping_quotes, receipt_confirmations, courier_services |
| `appeal-report` | M10 | Banding, laporan kendala/penyalahgunaan/selisih ongkir | appeals, reports |
| `notification` | M11 | Outbox, WhatsApp, Web Push, notifikasi dalam aplikasi | outbox_events, notifications, push_subscriptions |
| `files` | M12 | Unggah, URL bertanda tangan, enkripsi, watermark, retensi berkas | files |
| `audit` | M13 | Audit log berantai hash, riwayat perubahan, pemeriksaan integritas, redaksi | audit_log, change_history, audit_checkpoints, pseudonyms |
| `reporting` | M14 | Dasbor publik, KPI Admin | (view/materialized view) public_metrics |
| `master-data` | M15 | Katalog, kecamatan, jasa kirim, mitra, relawan, kata terlarang | catalog_items, districts, courier_services, support_partners, volunteers, blocked_words |
| `privacy` | M12/M16 | Retensi, legal hold, penghapusan terjadwal, ekspor riwayat akses | legal_holds, retention_runs |
| `platform` (shared) | — | Otorisasi, idempotensi, rate limit, error, clock, kunci, konfigurasi env | idempotency_keys, rate_limit_buckets |

### 3.1 Struktur folder ilustratif (bukan implementasi)

```
src/
  platform/        # auth guard, policy engine, idempotency, rate limit, errors, clock, db, crypto
  modules/
    identity/      # controller, service, repository, dto, policies
    admin-governance/
    organization/
    verification/
    donor/
    aid-request/
    donation/
    scoring/       # pure functions: computeScore(), filters, ranking
    matching/
    shipping/      # state machine shipment & quote
    appeal-report/
    notification/  # outbox dispatcher, adapters/whatsapp, adapters/webpush
    files/         # adapters/storage-s3, envelope crypto
    audit/
    reporting/
    master-data/
    privacy/
  worker/          # entry point job: deadlines, retention, integrity, outbox
test/
```

### 3.2 Lapisan di dalam modul

`Controller` (HTTP, validasi DTO) → `Policy` (otorisasi berbasis izin dan kepemilikan) → `Service` (aturan bisnis, state machine, transaksi) → `Repository` (SQL) → DB. Proyeksi respons dibuat oleh **presenter per audiens** (`AdminView`, `DonorView`, `CpView`, `PublicView`) sehingga field Donatur tidak pernah masuk ke objek respons CP (FR-136; lihat keamanan §5).

## 4. Pola komunikasi antarmodul

| Pola | Dipakai untuk | Aturan |
|---|---|---|
| Panggilan service sinkron di dalam satu transaksi DB | Transisi yang mengubah beberapa objek (mis. T-SHP-14 mengubah shipment, match, aid_request, donation) | Satu **Unit of Work** per perintah; semua perubahan status lintas objek terjadi dalam satu transaksi agar invarian §7.3 SKPL tidak pernah terlanggar |
| Domain event in-process → tabel `outbox_events` dalam transaksi yang sama | Notifikasi, pembaruan agregat dasbor | Event ditulis bersama perubahan data; worker mengirimkan setelah commit (at-least-once, idempoten) |
| Job terjadwal (pg-boss) | Batas waktu TO-01..TO-12, kedaluwarsa makanan, retensi, pemeriksaan integritas, pengingat | Setiap job idempoten, memproses ulang aman, berjalan ≤ 5 menit (NFR-016) |

Tidak ada modul yang membaca tabel modul lain secara langsung kecuali melalui **read model** yang didefinisikan (mis. `reporting` membaca view).

## 5. Integrasi eksternal

Semua integrasi lewat **port/adapter**. Implementasi nyata hanya dibuat setelah ada keputusan penyedia dan kredensial sah; sebelum itu dipakai adapter `Fake` (dev/test) yang mencatat pesan ke log lokal tanpa mengirim.

| Port | Kegunaan | Adapter MVP | Status keputusan |
|---|---|---|---|
| `MessageSender` | OTP, pesan WA penting (FR-053) | `FakeSender`; nanti `WhatsAppProviderX` | Penyedia belum dipilih (RD-12, PD-04) |
| `PushSender` | Web Push (FR-052) | Web Push standar (VAPID); FCM opsional | Tidak butuh kontrak berbayar |
| `ObjectStorage` | Berkas | S3-compatible | Penyedia cloud belum dipilih (PD-05) |
| `KeyManagement` | Enkripsi kunci data | KMS cloud | Mengikuti PD-05 |
| `Geocoder` | Alamat → koordinat/kecamatan (FR-116) | `NoopGeocoder`: memakai pin peta dari klien + tabel kecamatan (point-in-polygon atau centroid terdekat) | Penyedia opsional (TI-07) |
| `CourierGateway` | **Tidak ada** di MVP | Pemesanan manual; data dicatat (FR-124) | RD-11 |
| Pembayaran | **Tidak ada** | — | A9 |

## 6. Konfigurasi dan environment

| Jenis | Disimpan di | Contoh | Catatan |
|---|---|---|---|
| Konfigurasi infrastruktur | Variabel environment / secret manager | URL DB, bucket, KMS key id, kredensial WA | Tidak pernah di repositori; rotasi terjadwal |
| Konfigurasi bisnis berversi | Tabel `config_versions` (FR-060) | Bobot skor, nilai U, parameter K/L/P, radius, kuota, TO-01..TO-12, retensi | Diubah lewat API Admin `KELOLA_KONFIGURASI`; setiap versi immutable; snapshot merujuk versi |
| Data master | Tabel master | Katalog, kecamatan, jasa kirim, kata terlarang | Lewat API Admin |
| Feature flag | Tabel `feature_flags` | `courier_booking_enabled`, `whatsapp_live` | Mengunci fitur yang menunggu keputusan (RD-11, RD-12) |

Semua nilai bawaan [Default RD-xx] dari SKPL dimuat sebagai **config version 1** dengan penanda `assumption: true` dan rujukan RD, sehingga dapat diganti tanpa perubahan kode dan tetap tercatat sebagai asumsi.

| Environment | Tujuan | Data | Integrasi |
|---|---|---|---|
| `local` | Pengembangan | Seed sintetis | Semua adapter `Fake` |
| `staging` | Uji integrasi & UAT | Sintetis/anonim; **tidak** memakai data produksi | WA sandbox bila tersedia; storage terpisah |
| `production` | Operasi | Nyata | Hanya setelah PD-04/PD-05 diputuskan dan kredensial sah |

## 7. Pertimbangan non-fungsional

| NFR | Cara arsitektur memenuhinya |
|---|---|
| NFR-012 p95 ≤ 500/1.000/2.000 ms | Satu DB lokal di region yang sama; index sesuai query utama; daftar kandidat dihitung dengan prefilter SQL (kecamatan/bounding box) sebelum perhitungan skor di aplikasi |
| NFR-014 uptime 99,0% | 2 instance API di belakang load balancer; DB terkelola dengan failover; worker 1 instance (job idempoten, aman bila restart) |
| NFR-016 job ≤ 5 menit | Jadwal pg-boss tiap 1 menit untuk job batas waktu |
| NFR-017 RPO 24 jam / RTO 8 jam | Backup harian + PITR DB terkelola; versioning bucket |
| NFR-018 REST terpisah | API `/api/v1`, OpenAPI dihasilkan dari DTO |
| NFR-029 determinisme | Modul `scoring` berupa fungsi murni; jam (`Clock`) disuntikkan |
| NFR-033 konkurensi | Row lock dengan urutan kunci baku + partial unique index + kolom `version` (detail di dokumen matching) |

## 8. Hal yang belum dapat dirancang penuh

| Hal | Sebab | Penanganan |
|---|---|---|
| Adapter WhatsApp nyata | Penyedia & anggaran belum diputuskan (RD-12) | Port + adapter Fake; PD-04 |
| Pemesanan kurir Metode 2 nyata | Dukungan bayar oleh penerima belum divalidasi (RD-11) | Pencatatan manual; feature flag |
| Region/penyedia cloud | Belum diputuskan | PD-05; rancangan netral penyedia (S3, KMS, Postgres terkelola) |
| Batas data peta/geocoding | Penyedia tidak ditentukan | Pin peta dari klien + tabel kecamatan (TI-07) |
