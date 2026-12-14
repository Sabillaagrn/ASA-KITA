# Task 04 — Desain Database ASA KITA

| Item | Nilai |
|---|---|
| Versi | 0.1 (rancangan) |
| DBMS | PostgreSQL 16 (TD-03) |
| Dasar | SKPL v0.2 §7 (state), §8 (skor), §9 (data, visibilitas, retensi), §10 (audit) |
| Catatan | Rancangan logis dan fisik untuk ditinjau. **Bukan migrasi.** SQL di dokumen ini ilustratif |

---

## 1. Konvensi

| Hal | Aturan |
|---|---|
| Primary key | `uuid` (UUIDv7, urut waktu) kecuali `audit_log.id` (`bigint` identity, urutan rantai) |
| Waktu | `timestamptz`, disimpan UTC; jam aplikasi disuntikkan (`Clock`) |
| Status | Tipe `enum` PostgreSQL per objek, nilai sama persis dengan SKPL §7.1 |
| Uang (ongkir) | `numeric(12,0)` rupiah, tanpa desimal; hanya informasi, bukan transaksi (BR-11) |
| Skor | `numeric(7,4)` untuk S_eksak, `numeric(4,1)` untuk S_simpan, `smallint` untuk komponen |
| Koordinat | `numeric(9,6)` lat/lng (6 desimal sesuai SKPL §8.5) |
| Konkurensi | Kolom `version integer` pada objek ber-state (optimistic check) + row lock pada transisi (lihat dokumen matching §6) |
| Data pribadi langsung | Kolom bersufiks `_enc` = terenkripsi aplikasi (AES-256-GCM, kunci dari KMS); `_hmac` = blind index untuk pencarian sama-persis |
| Penghapusan | Tidak memakai `deleted_at` generik. Setiap entitas mengikuti strategi di §6 (hard delete, tombstone, atau redaksi) |
| Nama | snake_case, bahasa Inggris untuk nama teknis; nilai enum status bahasa Indonesia sesuai SKPL |

## 2. ERD (Mermaid)

### 2.1 Identitas, organisasi, verifikasi

```mermaid
erDiagram
  accounts ||--o| donor_profiles : "punya (0..1)"
  accounts ||--o| admin_profiles : "punya (0..1)"
  accounts ||--o{ cp_memberships : "anggota (maks 1 aktif)"
  accounts ||--o{ sessions : ""
  accounts ||--o{ consents : ""
  accounts ||--o| pseudonyms : "dipetakan"
  organizations ||--o{ cp_memberships : "1 PRIMARY + 0..N OPERATIONAL"
  cp_memberships ||--o{ cp_permissions : "izin eksplisit"
  admin_profiles ||--o{ admin_permissions : ""
  admin_requests }o--|| admin_profiles : "diajukan/diputus"
  districts ||--o{ organizations : ""
  districts ||--o{ accounts : ""
  organizations ||--o{ org_duplicate_candidates : ""
  checklist_results }o--|| verification_subject : "subject_type+subject_id"
  verification_decisions }o--|| verification_subject : ""
  files }o--|| accounts : "pemilik"
  flags }o--|| verification_subject : ""
  legal_holds }o--|| verification_subject : ""
```

### 2.2 Transaksi donasi

```mermaid
erDiagram
  organizations ||--o{ aid_requests : "mengajukan"
  cp_memberships ||--o{ aid_requests : "dibuat oleh"
  catalog_items ||--o{ aid_requests : ""
  catalog_items ||--o{ donations : ""
  accounts ||--o{ donations : "donatur"
  aid_requests ||--o{ score_snapshots : ""
  config_versions ||--o{ score_snapshots : ""
  config_versions ||--o{ candidate_runs : ""
  candidate_runs ||--o{ candidate_entries : ""
  candidate_entries }o--|| score_snapshots : ""
  donations ||--o{ matches : "0..1 aktif"
  aid_requests ||--o{ matches : "0..1 aktif"
  matches }o--|| score_snapshots : "snapshot terpilih"
  matches ||--o| shipments : "1 per match disetujui"
  shipments ||--o{ shipping_quotes : "maks 1 DIAJUKAN"
  shipping_quotes |o--o| shipping_quotes : "supersedes"
  courier_services ||--o{ shipments : ""
  shipments ||--o| receipt_confirmations : ""
  shipments ||--o{ reports : "kendala/selisih"
  appeals }o--|| verification_decisions : "atas keputusan"
  status_transitions }o--|| any_object : "riwayat status"
```

### 2.3 Audit, privasi, platform

```mermaid
erDiagram
  pseudonyms ||--o{ audit_log : "actor_pseudonym"
  audit_log }o--o| change_history : "change_ref + change_hash"
  audit_log ||--o{ audit_checkpoints : ""
  outbox_events ||--o{ notifications : ""
  accounts ||--o{ push_subscriptions : ""
  accounts ||--o{ idempotency_keys : ""
```

`verification_subject` dan `any_object` adalah relasi polimorfik (`subject_type` + `subject_id`). Integritasnya dijaga oleh service dan constraint `CHECK` pada nilai `subject_type`; FK polimorfik tidak didukung PostgreSQL (TD-12).

## 3. Tabel

Notasi: **PK**, **FK→tabel**, **U** unique, **NN** not null (kolom tanpa keterangan "null" berarti NN).

### 3.1 Identitas & akses (`identity`, `admin-governance`)

**accounts**
| Kolom | Tipe | Keterangan |
|---|---|---|
| id | uuid PK | |
| account_type | enum `USER`,`ADMIN` | BR-29: Admin tidak dapat punya peran lain |
| name | varchar(100) | Nama tampilan akun; diredaksi saat hapus |
| phone_enc | bytea | No. WA terenkripsi |
| phone_hmac | bytea | HMAC-SHA256(No. WA ternormalisasi E.164, kunci khusus) untuk login & cek duplikat |
| email_enc | bytea null | Opsional, bukan identitas (RD-15) |
| district_id | FK→districts | |
| password_hash | text | Argon2id |
| status | enum akun (MENUNGGU_OTP, AKTIF, TERKUNCI_SEMENTARA, NONAKTIF, DALAM_PENGHAPUSAN, DIHAPUS) | |
| failed_login_count | smallint default 0 | FR-137 |
| locked_until | timestamptz null | |
| age_declared_at | timestamptz | FR-008 |
| text_scale | smallint default 100 | FR-010 |
| deletion_requested_at | timestamptz null | TO-09 |
| created_at, updated_at | timestamptz | |
| version | int | |
Index/constraint: `U(phone_hmac) WHERE status <> 'DIHAPUS'`; `CHECK (status <> 'DIHAPUS' OR (phone_enc IS NULL AND name = '[dihapus]'))`.

**otp_challenges**: id PK; phone_hmac; purpose enum (`REGISTRASI`,`RESET_SANDI`,`GANTI_NOMOR`,`UNDANGAN_CP`,`STEP_UP_ADMIN`); code_hmac bytea; expires_at; attempts smallint; consumed_at null; created_at. Index `(phone_hmac, purpose, created_at desc)`. Baris dihapus 24 jam setelah kedaluwarsa.

**sessions**: id PK; account_id FK; token_hash bytea **U**; active_role enum (`DONATUR`,`CP`,`ADMIN`) null; active_membership_id FK→cp_memberships null; step_up_at timestamptz null (Admin); created_at; last_seen_at; idle_expires_at; absolute_expires_at; revoked_at null. Index `(account_id) WHERE revoked_at IS NULL`.

**consents**: id PK; account_id FK; consent_version varchar(20); accepted_at. U(account_id, consent_version).

**push_subscriptions**: id PK; account_id FK; endpoint_enc; keys_enc; created_at; revoked_at null.

**donor_profiles** (`donor`)
| Kolom | Tipe | Keterangan |
|---|---|---|
| account_id | uuid PK, FK→accounts | 1 akun : 0..1 profil Donatur |
| verification_status | enum (MENUNGGU_VERIFIKASI, PERLU_REVISI, TERVERIFIKASI, DITOLAK, DITANGGUHKAN) | |
| display_name | varchar(60) null | Nama tampilan bila tidak anonim |
| is_anonymous | boolean default false | FR-041; disalin ke `matches.donor_anonymous` saat T-MAT-02 |
| ktp_required | boolean default false | CK-DON-05 terpicu |
| verified_at | timestamptz null | |
| version | int | |
Constraint trigger: akun `account_type='ADMIN'` tidak boleh punya baris (BR-29).

**admin_profiles**: account_id PK FK; status enum (`AKTIF`,`NONAKTIF`); created_via enum (`BOOTSTRAP`,`PERSETUJUAN`); created_at.

**admin_permissions**: admin_id FK; permission enum (`AKSES_DOKUMEN`,`AKSES_IDENTITAS_DONATUR`,`LEGAL_HOLD`,`KELOLA_KONFIGURASI`,`KELOLA_ADMIN`,`LIHAT_RIWAYAT_PERUBAHAN`); granted_at; granted_via_request_id FK→admin_requests null (null hanya untuk bootstrap). PK(admin_id, permission).

**admin_requests**: id PK; type enum (`BUAT_ADMIN`,`BERI_IZIN`,`CABUT_IZIN`,`NONAKTIFKAN_ADMIN`); target_admin_id null; payload jsonb (tanpa No. WA mentah; berisi phone_hmac & nama); requested_by FK→admin_profiles; status enum (MENUNGGU_PERSETUJUAN, DISETUJUI, DITOLAK); decided_by null; decided_at null; expires_at; created_at. `CHECK (decided_by IS NULL OR decided_by <> requested_by)`; `CHECK (target_admin_id IS NULL OR target_admin_id <> requested_by)` (Admin tidak dapat memberi izin untuk dirinya).

**admin_conflict_declarations**: id PK; admin_id FK; subject_type; subject_id; declared_at; revoked_at null. Index `(subject_type, subject_id)`.

**system_bootstrap**: id smallint PK (=1); bootstrap_locked boolean; locked_at; admins_created smallint. Hanya dapat diubah oleh peran DB `bootstrap_operator` (TD-21).

### 3.2 Organisasi & CP (`organization`)

**organizations**
| Kolom | Tipe | Keterangan |
|---|---|---|
| id | uuid PK | |
| name | varchar(150) | |
| name_normalized | varchar(150) | Untuk FR-089 (huruf kecil, tanpa tanda baca/kata umum) |
| category_code | varchar(30) FK→org_categories | RD-16 |
| category_other | varchar(60) null | Wajib bila `LAINNYA` |
| address_line | varchar(300) | Visibilitas terbatas §9.3 |
| address_normalized | varchar(300) | FR-089 (b) |
| district_id | FK→districts | |
| lat, lng | numeric(9,6) | FR-117 |
| description | varchar(1000) | Kelompok yang dilayani |
| status | enum org (DRAF … NONAKTIF) | |
| public_name_consent | boolean default false | FR-055 |
| verified_at | timestamptz null | |
| version | int | |
Index: `(district_id, category_code, status)`; `(district_id, name_normalized)`; trigram index `gin (name_normalized gin_trgm_ops)` untuk kemiripan (TD-13).

**cp_memberships**
| Kolom | Tipe | Keterangan |
|---|---|---|
| id | uuid PK | |
| organization_id | FK→organizations | |
| account_id | FK→accounts null | null selama DIUNDANG dan belum ada akun |
| invited_phone_hmac | bytea null | Undangan |
| role | enum `PRIMARY`,`OPERATIONAL` | |
| status | enum (DIUNDANG, MENUNGGU_VERIFIKASI, PERLU_REVISI, TERVERIFIKASI, DITOLAK, NONAKTIF) | |
| position_title | varchar(60) null | |
| invited_by | FK→cp_memberships null | |
| invite_expires_at | timestamptz null | TO-11 |
| verified_at | timestamptz null | |
| version | int | |
Constraint penting:
- `U(organization_id) WHERE role='PRIMARY' AND status NOT IN ('NONAKTIF','DITOLAK')` → tepat satu CP Utama aktif (I-6). Status DITOLAK untuk CP Utama hanya transien sampai pengalihan (FR-119); organisasi tidak dapat diverifikasi selama itu (BR-19).
- `U(account_id) WHERE status NOT IN ('NONAKTIF','DITOLAK')` → FR-083.
- Trigger: `account_type` harus `USER`.

**cp_permissions**: membership_id FK; permission enum (`KELOLA_PENGAJUAN`,`KELOLA_PENERIMAAN`,`SETUJUI_ONGKIR`); granted_by FK→cp_memberships; granted_at. PK(membership_id, permission). `CHECK`: baris hanya untuk membership `OPERATIONAL` (trigger). Izin non-delegable **tidak ada** sebagai nilai enum, sehingga secara struktur tidak dapat didelegasikan (A2).

**org_duplicate_candidates**: id PK; organization_id FK; other_organization_id FK; reason enum (`NAMA_MIRIP`,`ALAMAT_SAMA`,`WA_CP_SAMA`); similarity numeric(3,2) null; reviewed_by null; reviewed_at null. U(organization_id, other_organization_id, reason).

### 3.3 Verifikasi (`verification`)

**checklist_results**: id PK; subject_type enum (`DONATUR`,`ORGANISASI`,`CP`,`HIBAH`,`PENGAJUAN`,`MATCHING`,`PENGIRIMAN`); subject_id uuid; checklist_code (`CK-DON` …); item_code (`CK-DON-01` …); result enum (`LOLOS`,`GAGAL`,`TIDAK_BERLAKU`); checked_by FK→admin_profiles null (null = sistem, CK-SHP M1); checked_at; note_ref FK→change_history null. Index `(subject_type, subject_id, item_code, checked_at desc)`. Hasil terbaru per butir dipakai.

**checklist_definitions**: item_code PK; checklist_code; label; mandatory_rule enum (`WAJIB`,`WAJIB_BILA_MAKANAN`,`WAJIB_BILA_TERPICU`,`WAJIB_BILA_BUKAN_REKOMENDASI`,`OPSIONAL`); active; locked boolean (butir W SKPL tidak dapat dinonaktifkan).

**verification_decisions**: id PK; subject_type; subject_id; decision enum (`TERVERIFIKASI`,`PERLU_REVISI`,`DITOLAK`); reason_code varchar(40) null; reason_ref FK→change_history null; decided_by FK→admin_profiles; decided_at; appeal_window_ends_at null. Index `(subject_type, subject_id, decided_at desc)`.

**field_visits**: id PK; organization_id FK; executor varchar(100); visited_on date; result enum; note_ref FK→change_history null.

**flags**: id PK; subject_type (`AKUN`,`ORGANISASI`,`HIBAH`,`PENGIRIMAN`,`DONATUR`); subject_id; kind enum (`DICURIGAI`,`DITAHAN`,`BIAS`,`ESKALASI`); reason_code; set_by null (sistem); set_at; cleared_by null; cleared_at null. `U(subject_type, subject_id, kind) WHERE cleared_at IS NULL`.

### 3.4 Pengajuan & hibah (`aid-request`, `donation`)

**aid_requests**
| Kolom | Tipe | Keterangan |
|---|---|---|
| id | uuid PK | |
| organization_id | FK | |
| created_by_membership_id | FK→cp_memberships | |
| catalog_item_id | FK | Satu item (RD-17b) |
| qty_requested | int CHECK > 0 | |
| qty_fulfilled | int default 0 | CHECK `qty_fulfilled <= qty_requested` (I-7) |
| beneficiaries | int CHECK > 0 | n |
| vulnerable_count | int | r yang diisi CP, CHECK `<= beneficiaries` |
| vulnerable_count_verified | int null | r terverifikasi Admin (dipakai skor) |
| urgency | enum (`MENDESAK`,`MINGGU_INI`,`REGULER`) | |
| urgency_verified | enum null | |
| reason_text | varchar(500) | Dilihat Donatur; filter adab |
| status | enum pengajuan | |
| first_verified_at | timestamptz null | Dasar L; tidak berubah (SKPL §8.3) |
| quota_exception_appeal_id | FK→appeals null | FR-014 |
| honesty_declared_at | timestamptz | FR-064 |
| version | int | |
Index: `(status, catalog_item_id)` untuk kandidat; `(organization_id, status)` untuk kuota.

Data kerentanan diminimalkan: **hanya jumlah agregat** (n dan r), tidak ada rincian per orang dan tidak ada kategori kerentanan per orang (lihat matching §2.3).

**donations** (hibah)
| Kolom | Tipe | Keterangan |
|---|---|---|
| id | uuid PK | |
| donor_account_id | FK→accounts | |
| catalog_item_id | FK | |
| kind | enum `BARANG`,`MAKANAN` | |
| qty_total | int CHECK > 0 | |
| qty_distributed | int default 0 | CHECK `<= qty_total` |
| condition | enum (`BARU`,`LAYAK_PAKAI`) null | Barang |
| is_halal, is_sealed | boolean null | Makanan (wajib true) |
| best_before | timestamptz null | Makanan; CHECK wajib bila MAKANAN |
| pickup_lat, pickup_lng | numeric(9,6) | Sensitivitas tinggi |
| pickup_district_id | FK→districts | |
| pickup_address_enc | bytea | Alamat jemput terenkripsi |
| ready_from, ready_until | timestamptz | CHECK `ready_until > ready_from` |
| preferred_method | enum `METODE_1`,`METODE_2` | FR-090 |
| status | enum hibah | |
| verified_at | timestamptz null | |
| eligibility_declared_at | timestamptz | FR-064 |
| version | int | |
Index: `(status, kind, catalog_item_id)`; `(status, best_before) WHERE kind='MAKANAN'` untuk job kedaluwarsa dan antrean.

Jumlah tersedia hibah = `qty_total − qty_distributed` (alokasi aktif dicegah oleh "satu matching aktif per hibah").

### 3.5 Skor & matching (`scoring`, `matching`)

**config_versions**: id PK; version int **U**; params jsonb (skema tervalidasi: weights, urgency_values, k/l/p params, radius_km, food_min_hours, quota, timeouts TO-01..TO-12, retention, bias_threshold, recommend_cooldown_days, generic_category_threshold); assumptions jsonb (daftar RD yang masih default); reason_text; created_by; created_at; is_active boolean. `U(is_active) WHERE is_active` (tepat satu aktif). CHECK bobot = 1.00 divalidasi di service dan trigger.

**score_snapshots**: id PK; aid_request_id FK; evaluated_at; config_version_id FK; algorithm_version varchar(20); inputs jsonb (`urgency`, `n`, `r`, `first_verified_at`, `n90`); u, k, l, p smallint CHECK 0..100; s_exact numeric(7,4); s_stored numeric(4,1); created_reason enum (`VERIFIKASI`,`KANDIDAT`,`KALIBRASI`,`BANDING`). Index `(aid_request_id, evaluated_at desc)`. Immutable (trigger menolak UPDATE).

**candidate_runs**: id PK; direction enum (`UNTUK_HIBAH`,`UNTUK_PENGAJUAN`); donation_id null; aid_request_id null; evaluated_at; config_version_id; created_by FK→admin_profiles; valid_until (evaluated_at + 15 menit, SKPL §8.6).

**candidate_entries**: run_id FK; donation_id; aid_request_id; rank int null (null bila tidak lolos); eligible boolean; failed_filters text[] (E1..E8 + alasan); distance_km numeric(6,1) null; score_snapshot_id FK null. PK(run_id, donation_id, aid_request_id).

**matches**
| Kolom | Tipe | Keterangan |
|---|---|---|
| id | uuid PK | |
| donation_id | FK | |
| aid_request_id | FK | |
| qty_allocated | int CHECK > 0 | = min(tersedia, sisa) saat dibuat |
| candidate_run_id | FK | |
| score_snapshot_id | FK | Snapshot terpilih (tidak berubah) |
| chosen_rank | int | 1 = Rekomendasi |
| selection_reason_ref | FK→change_history null | Wajib bila rank ≠ 1 |
| status | enum matching | |
| response_deadline | timestamptz | TO-01/TO-02 |
| donor_anonymous | boolean null | Disalin saat DISETUJUI_DONATUR |
| delivery_method | enum null | Dipilih saat setuju |
| created_by | FK→admin_profiles | |
| decided_at, ended_at | timestamptz null | |
| end_reason | varchar(40) null | `DATA_BERUBAH`, `KEDALUWARSA`, dll. |
| donor_reject_reason | enum null | FR-037 |
| version | int | |
Constraint kunci (I-1):
- `U(donation_id) WHERE status IN ('DICOCOKKAN','DISETUJUI_DONATUR')`
- `U(aid_request_id) WHERE status IN ('DICOCOKKAN','DISETUJUI_DONATUR')`
Index `(status, response_deadline)` untuk job; `(donation_id, aid_request_id, status, ended_at)` untuk filter E8.

### 3.6 Pengiriman (`shipping`)

**courier_services**: id PK; name; type enum (`RELAWAN`,`KURIR_LOKAL`,`LAYANAN_DARING`); supports_cod boolean (bayar di tujuan); active.

**shipments**
| Kolom | Tipe | Keterangan |
|---|---|---|
| id | uuid PK | |
| match_id | FK **U** | I-2 |
| method | enum `METODE_1`,`METODE_2` | |
| status | enum pengiriman (10 status) | |
| m1_mode | enum (`ANTAR_SENDIRI`,`KURIR_PIHAK_KETIGA`) null | |
| fee_to_org | boolean null | M1: ada ongkir bagi organisasi |
| courier_service_id | FK null | |
| booked_by | enum (`ASA_KITA`,`ORGANISASI`) null | FR-124 |
| booking_ref | varchar(60) null | ID pesanan |
| tracking_no | varchar(60) null | Resi |
| courier_name | varchar(100) null | |
| courier_contact_enc | bytea null | |
| eta | timestamptz null | |
| approved_fee | numeric(12,0) null | Dari penawaran DISETUJUI terakhir |
| actual_fee | numeric(12,0) null | Dicatat pengirim (M1 Donatur, M2 Admin) — sumber kebenaran tunggal (M-12) |
| payment_status | enum (`BELUM`,`SUDAH`) null | Dicatat CP `KELOLA_PENERIMAAN` |
| paid_amount_reported | numeric(12,0) null | Dicatat CP (FR-134) |
| dispatched_at, received_at, completed_at | timestamptz null | |
| qty_received | int null | CHECK `<= qty_allocated` (validasi service) |
| end_reason_code | varchar(40) null | GAGAL/DIBATALKAN |
| version | int | |
Invarian I-3 ditegakkan oleh trigger `shipments_fee_guard`: bila status masuk SIAP_DIKIRIM, KURIR_DIPESAN, atau DIKIRIM dan pengiriman memerlukan ongkir (Metode 2 selain relawan Rp0, atau Metode 1 dengan `fee_to_org = true`), maka harus ada penawaran DISETUJUI dan `actual_fee` (bila sudah diisi) ≤ `approved_fee`.

**shipping_quotes**: id PK; shipment_id FK; amount numeric(12,0) CHECK ≥ 0; courier_service_id FK; payment_mode enum (`BAYAR_DI_TUJUAN`,`DIBAYAR_ORG_SAAT_PESAN`); proposed_by_role enum (`DONATUR`,`ADMIN`); proposed_by FK→accounts; status enum (DIAJUKAN, DISETUJUI, DITOLAK, KEDALUWARSA, DIGANTIKAN, DIBATALKAN); deadline; supersedes_quote_id FK null; decided_by_membership_id FK null; decided_at; decision_reason_code null. `U(shipment_id) WHERE status='DIAJUKAN'`; `U(shipment_id) WHERE status='DISETUJUI'`.

**receipt_confirmations**: id PK; shipment_id FK **U**; confirmed_by_membership_id FK; qty_ok boolean; fit_ok boolean; qty_received int; rating smallint null CHECK 1..5; prayer_text varchar(300) null; prayer_public boolean; created_at.

### 3.7 Banding & laporan (`appeal-report`)

**appeals**: id PK; type enum (`PENOLAKAN_DONATUR`,`PENOLAKAN_ORGANISASI`,`PENOLAKAN_CP`,`PENOLAKAN_PENGAJUAN`,`PENOLAKAN_HIBAH`,`KEBUTUHAN_MENDESAK`,`KENDALA_PENYALURAN`); decision_id FK→verification_decisions null; subject_type; subject_id; appellant_account_id; body_ref FK→change_history; status enum (DIAJUKAN, DITINJAU, DITERIMA, DITOLAK); reviewer_admin_id null; sla_paused boolean; decided_at null. `U(decision_id) WHERE decision_id IS NOT NULL` (satu banding per keputusan, RD-17d).

**reports**: id PK; type enum (`KENDALA`,`PENYALAHGUNAAN`,`SELISIH_ONGKIR`); subject_type; subject_id; reporter_account_id; body_ref FK→change_history; amount_reported numeric(12,0) null; status enum (TERBUKA, SELESAI); resolution_code null; resolved_by null; resolved_at null.

### 3.8 Riwayat status

**status_transitions**: id bigint identity PK; object_type; object_id; from_status null; to_status; transition_code (`T-SHP-04` …); actor_kind enum (`AKUN`,`SISTEM`); actor_account_id FK null; at; reason_code null. Index `(object_type, object_id, at)`. Dipakai untuk tampilan riwayat (FR-017) dan metrik; **tidak** memuat teks bebas.

### 3.9 Berkas (`files`)

**files**: id PK; owner_account_id FK; subject_type; subject_id; kind enum (`KTP`,`SURAT_CP`,`DOK_ORGANISASI`,`DOK_PENGAJUAN`,`FOTO_HIBAH`,`BUKTI_KIRIM`,`BUKTI_TERIMA`,`DOK_MITRA`); sensitivity enum (`TINGGI`,`SEDANG`); storage_key varchar(200) U (acak, tanpa informasi pribadi); content_type; size_bytes CHECK ≤ 5 MB; sha256 bytea; encryption enum (`SSE`,`ENVELOPE`); wrapped_dek bytea null; status enum (`MENUNGGU_UNGGAH`,`AKTIF`,`DIHAPUS`); retention_basis enum; retention_until timestamptz null; created_at; deleted_at null. Index `(status, retention_until)`.

### 3.10 Audit & riwayat perubahan (`audit`)

**pseudonyms**: pseudonym uuid PK (acak, bukan turunan id akun); account_id uuid **U** FK→accounts. Dihapus saat akun DIHAPUS. Akses baca: hanya service audit untuk Admin yang berwenang.

**audit_log** (append-only)
| Kolom | Tipe | Keterangan |
|---|---|---|
| id | bigint identity PK | Urutan rantai |
| at | timestamptz | |
| actor_pseudonym | uuid null | null = sistem |
| actor_role | enum (`DONATUR`,`CP_UTAMA`,`CP_OPERASIONAL`,`ADMIN`,`SISTEM`,`PUBLIK`) | |
| action_code | varchar(50) | §10.2 SKPL |
| object_type | varchar(30) | |
| object_ref | uuid | Untuk objek yang merupakan orang (akun, profil Donatur, keanggotaan CP) **memakai pseudonim**; untuk objek lain memakai id objek |
| old_status, new_status | varchar(40) null | |
| reason_code | varchar(40) null | Kode, bukan teks |
| change_ref | uuid null | → change_history.id |
| change_hash | bytea null | SHA-256 isi change_history saat ditulis |
| prev_hash | bytea | |
| hash | bytea | SHA-256(prev_hash ‖ kanonik(kolom di atas)) |
Hak DB: peran aplikasi hanya `INSERT, SELECT`; trigger menolak `UPDATE/DELETE`; penulisan diserialkan dengan `pg_advisory_xact_lock(AUDIT_CHAIN)` (TD-15). Partisi per tahun untuk retensi 5 tahun.

**change_history** (dapat diredaksi): id uuid PK; at; object_type; object_id; field_changes jsonb (`[{field, old, new}]`); free_text jsonb (`reason`, `purpose`, `note`, `body`); subject_account_ids uuid[] (orang yang datanya dimuat, untuk redaksi saat hapus); redacted_at null; content_hash bytea (hash saat ditulis). Redaksi mengosongkan `field_changes`/`free_text` menjadi `{"redacted":true}` tetapi **tidak** mengubah `content_hash` dan `audit_log.change_hash`.

**audit_checkpoints**: id PK; last_audit_id bigint; chain_hash bytea; created_at; segment_year int. Dibuat harian dan sebelum menghapus segmen > 5 tahun.

### 3.11 Privasi (`privacy`)

**legal_holds**: id PK; subject_type (`AKUN`,`ORGANISASI`,`PENGAJUAN`,`HIBAH`,`PENGIRIMAN`); subject_id; reason_code; reason_ref FK→change_history; placed_by; placed_at; review_by date (≤ 90 hari); status enum (AKTIF, DICABUT); released_by null; released_at null. Index `(subject_type, subject_id) WHERE status='AKTIF'`.

**erasure_ledger**: account_id uuid PK (id tombstone, tanpa PII); erased_at. Dipakai job replay penghapusan setelah restore backup (TD-29).

**retention_runs**: id PK; started_at; finished_at; items_deleted int; items_skipped_hold int; errors int.

### 3.12 Notifikasi & platform

**outbox_events**: id bigint PK; type; aggregate_type; aggregate_id; payload jsonb (**tanpa** PII Donatur; penerima dirujuk dengan account_id); created_at; processed_at null; attempts smallint.

**notifications**: id PK; account_id FK; event_code; title; body (dibuat dari template per audiens); channel enum (`DALAM_APLIKASI`,`PUSH`,`WHATSAPP`); status enum (`ANTRE`,`TERKIRIM`,`GAGAL`); attempts; last_error_code; read_at null; created_at. Dihapus 180 hari setelah dibaca (TD-24, asumsi).

**idempotency_keys**: key varchar(80); account_id; endpoint; request_hash; response_status; response_body jsonb; created_at; expires_at (24 jam, NFR-026). PK(account_id, key).

**rate_limit_buckets**: key varchar(120) PK (mis. `login:<phone_hmac>`, `otp:<phone_hmac>`, `ip:<hash>`); window_start; count.

**feature_flags**: key PK; enabled; updated_by; updated_at.

### 3.13 Data master (`master-data`)

districts (id varchar(10) PK kode Kemendagri; name; regency; centroid_lat/lng; is_pilot boolean; boundary jsonb null), org_categories (code PK; label; active), catalog_items (id; name; category; unit; kind; active), support_partners (id; name; status enum MENUNGGU_VERIFIKASI/TERVERIFIKASI; legal_doc_file_id), volunteers (id; name; contact_enc; active), blocked_words (id; word; active).

## 4. Relasi kunci dan dukungan kebutuhan

| Kebutuhan | Dukungan skema |
|---|---|
| Organisasi banyak CP, tepat 1 CP Utama | `cp_memberships` + partial unique PRIMARY |
| Beberapa peran per akun | `donor_profiles` (0..1) + `cp_memberships` (maks 1 aktif); `account_type` memisahkan Admin |
| Izin CP eksplisit | `cp_permissions` hanya untuk OPERATIONAL; enum tidak memuat hak eksklusif CP Utama |
| Transaksi donasi | `donations` → `matches` → `shipments` → `shipping_quotes`, `receipt_confirmations` |
| Permintaan | `aid_requests` dengan `qty_fulfilled` |
| Satu matching aktif per objek | Dua partial unique di `matches` |
| Persetujuan ongkir | `shipping_quotes` dengan rantai `supersedes_quote_id` |
| Riwayat status | `status_transitions` (aplikasi) + `audit_log` (akuntabilitas) |
| Snapshot skor | `score_snapshots` immutable + `config_versions` |

## 5. Index utama per query kritis

| Query | Index |
|---|---|
| Kandidat pengajuan untuk hibah | `aid_requests(status, catalog_item_id)` + join organizations `(status, district_id)`; prefilter bounding box dari lat/lng |
| Job batas waktu matching | `matches(status, response_deadline)` |
| Job tenggat ongkir | `shipping_quotes(status, deadline)` |
| Job kedaluwarsa makanan | `donations(status, best_before) WHERE kind='MAKANAN'` |
| Job retensi berkas | `files(status, retention_until)` |
| Antrean verifikasi | Partial index per tabel `WHERE status='MENUNGGU_VERIFIKASI'` / `'DIAJUKAN'` |
| Kuota pengajuan | `aid_requests(organization_id, status)` |
| Riwayat akses berkas milik pengguna | `audit_log(object_type, object_ref, at)` dengan `action_code='FILE_ACCESSED'` |

## 6. Strategi penghapusan per entitas

Tidak ada "soft delete" umum, karena soft delete menyisakan data pribadi tanpa dasar. Strateginya dibedakan:

| Entitas | Strategi saat akun dihapus (T-ACC-08) atau retensi habis |
|---|---|
| accounts | **Tombstone**: baris tetap (menjaga FK transaksi), `name='[dihapus]'`, `phone_enc/email_enc/password_hash` = NULL, `phone_hmac` = NULL, status DIHAPUS. Tidak ada lagi data yang mengidentifikasi orang |
| donor_profiles, consents, sessions, push_subscriptions, otp | **Hard delete** |
| cp_memberships | Status NONAKTIF; `position_title` NULL; `invited_phone_hmac` NULL |
| pseudonyms | **Hard delete** → entri audit tidak dapat dihubungkan ke orang |
| files milik akun | Objek di storage dihapus + `wrapped_dek` dihapus (crypto-shredding); baris `files` status DIHAPUS tanpa storage_key |
| change_history yang memuat akun (`subject_account_ids`) | **Redaksi** |
| donations.pickup_address_enc, shipments.courier_contact_enc | Dikosongkan saat akun Donatur dihapus atau 2 tahun setelah pengiriman akhir (yang lebih dulu) |
| aid_requests, donations, matches, shipments | **Dipertahankan** sebagai catatan penyaluran tanpa data pribadi (dirujuk ke tombstone); dihapus sesuai retensi bukti (RD-10) |
| audit_log | **Tidak pernah diubah**; segmen > 5 tahun dihapus setelah checkpoint |
| Data di bawah legal hold aktif | Ditunda sampai hold DICABUT |

Detail interaksi audit vs penghapusan ada di `task-04-desain-keamanan-rbac.md` §8.

## 7. Strategi penyimpanan dokumen

1. Klien meminta slot unggah (`POST /files/upload-intents`) → backend membuat baris `files` (MENUNGGU_UNGGAH) dan presigned PUT URL berlaku 5 menit dengan batas ukuran dan content-type.
2. Untuk `KTP` dan `SURAT_CP` (sensitivitas TINGGI): unggah melalui backend (bukan langsung ke storage) agar dapat dienkripsi envelope sebelum disimpan: DEK acak per berkas, dienkripsi dengan KEK di KMS (`wrapped_dek`). Foto lain memakai SSE storage dan EXIF dihapus oleh worker sebelum status AKTIF (FR-115).
3. Bucket privat, tanpa listing publik, versioning aktif, lifecycle rule menghapus versi lama 7 hari setelah penghapusan (agar crypto-shredding efektif juga untuk SSE).
4. Akses baca: backend memeriksa izin → membuat URL bertanda tangan 5 menit (TO-12) ke **pratinjau yang diberi watermark** (dirender worker, disimpan sementara 10 menit) untuk Admin; pemilik melihat berkas asli miliknya. Setiap akses → `FILE_ACCESSED`.

## 8. Strategi audit log dan riwayat perubahan

Ringkas (detail di dokumen keamanan §7–8): audit log = siapa (pseudonim), apa (kode), kapan, objek, status lama/baru, kode alasan, hash rantai. Riwayat perubahan = isi (nilai lama/baru, teks alasan, tujuan akses) yang dapat diredaksi, dihubungkan dengan hash. Penulisan audit terjadi di transaksi yang sama dengan perubahan data (tidak ada perubahan tanpa audit, I-8).
