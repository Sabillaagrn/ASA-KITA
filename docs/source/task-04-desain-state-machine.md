# Task 04 — Desain State Machine dan Alur Transaksi

| Item | Nilai |
|---|---|
| Versi | 0.1 (rancangan) |
| Dasar | SKPL v0.2 §7 (T-ACC, T-DON, T-ORG, T-CP, T-REQ, T-ITM, T-MAT, T-SHP, T-QUO, T-APL, T-ADM), invarian I-1..I-8 |
| Prinsip | Kode transisi sama dengan SKPL; dokumen ini menambahkan cara penegakan teknis: guard, kunci, efek, audit |

---

## 1. Mekanisme umum

### 1.1 Mesin transisi
Setiap objek ber-state punya **tabel transisi deklaratif** di kode (`transitionCode → {from[], to, actorPolicy, guard(), effects()}`) yang dihasilkan dari tabel SKPL §7.2. Satu fungsi `applyTransition(objectRef, code, actor, input)`:

1. Mulai transaksi DB (`READ COMMITTED`).
2. Ambil **kunci baris** semua objek yang akan diubah, dalam **urutan kunci baku** (§1.2).
3. Validasi: status sumber ∈ `from`, `version` sesuai (bila dikirim klien), policy aktor, guard bisnis.
4. Ubah status + `version = version + 1`; jalankan efek ke objek terkait (juga sudah terkunci).
5. Tulis `status_transitions`, `audit_log` (dan `change_history` bila ada isi), `outbox_events`.
6. Periksa invarian yang relevan (assertion di service; I-1 dan I-2 juga dijaga constraint DB).
7. Commit. Gagal di langkah mana pun → rollback penuh; tidak ada status setengah jadi.

Semua transisi **memerlukan audit** (I-8). Kolom "Audit" di tabel di bawah menyebut kode event SKPL.

### 1.2 Urutan kunci baku (mencegah deadlock)
`organizations` → `cp_memberships` → `donor_profiles` → `donations` → `aid_requests` → `matches` → `shipments` → `shipping_quotes`. Di dalam satu tabel, urut berdasarkan `id`. Job dan endpoint memakai urutan yang sama.

### 1.3 Pemicu
| Pemicu | Contoh |
|---|---|
| Endpoint (aktor manusia) | Setujui ongkir, tandai dikirim |
| Efek berantai di transaksi yang sama | T-SHP-14 → T-MAT-05 → T-REQ-08/06 → T-ITM-09/06 |
| Job terjadwal (aktor SISTEM) | T-MAT-04, T-QUO-04, T-ITM-08, T-ACC-08, T-CP-02 |

## 2. Akun & verifikasi organisasi

### 2.1 Akun
```mermaid
stateDiagram-v2
  [*] --> MENUNGGU_OTP: T-ACC-01 registrasi
  MENUNGGU_OTP --> AKTIF: T-ACC-02 OTP benar
  AKTIF --> TERKUNCI_SEMENTARA: T-ACC-03 5x gagal
  TERKUNCI_SEMENTARA --> AKTIF: T-ACC-04 15 menit/reset
  AKTIF --> NONAKTIF: T-ACC-05 Admin
  NONAKTIF --> AKTIF: T-ACC-06 Admin
  AKTIF --> DALAM_PENGHAPUSAN: T-ACC-07 pemilik
  NONAKTIF --> DALAM_PENGHAPUSAN: T-ACC-07
  DALAM_PENGHAPUSAN --> AKTIF: T-ACC-09 batal
  DALAM_PENGHAPUSAN --> DIHAPUS: T-ACC-08 job
  DIHAPUS --> [*]
```
Catatan teknis: MENUNGGU_OTP > 24 jam dihapus job (bukan transisi; baris belum menjadi akun bermakna). T-ACC-07 guard: `NOT EXISTS` transaksi tidak-akhir milik akun + tidak ada hold + bukan CP Utama dengan CP Operasional TERVERIFIKASI. T-ACC-08 menjalankan alur penghapusan (keamanan §8); bila akun CP Utama tunggal → T-ORG-09 dalam transaksi yang sama.

### 2.2 Organisasi
```mermaid
stateDiagram-v2
  [*] --> DRAF: T-ORG-01
  DRAF --> MENUNGGU_VERIFIKASI: T-ORG-02 bukti lengkap
  PERLU_REVISI --> MENUNGGU_VERIFIKASI: T-ORG-02
  MENUNGGU_VERIFIKASI --> TERVERIFIKASI: T-ORG-03 CK-ORG lolos + CP Utama TERVERIFIKASI
  MENUNGGU_VERIFIKASI --> PERLU_REVISI: T-ORG-04
  MENUNGGU_VERIFIKASI --> DITOLAK: T-ORG-05
  PERLU_REVISI --> DITOLAK: T-ORG-05
  DITOLAK --> MENUNGGU_VERIFIKASI: T-ORG-06 banding diterima
  TERVERIFIKASI --> MENUNGGU_VERIFIKASI: T-ORG-07 ubah data inti
  TERVERIFIKASI --> DITANGGUHKAN: T-ORG-08
  DITANGGUHKAN --> TERVERIFIKASI: T-ORG-08b
  DRAF --> NONAKTIF: T-ORG-09
  MENUNGGU_VERIFIKASI --> NONAKTIF: T-ORG-09
  PERLU_REVISI --> NONAKTIF: T-ORG-09
  TERVERIFIKASI --> NONAKTIF: T-ORG-09
  DITANGGUHKAN --> NONAKTIF: T-ORG-09
  NONAKTIF --> MENUNGGU_VERIFIKASI: T-ORG-10 Admin
```

| Kode | Dari → Ke | Aktor | Guard teknis | Kunci | Efek terkait | Audit |
|---|---|---|---|---|---|---|
| T-ORG-02 | DRAF/PERLU_REVISI → MENUNGGU_VERIFIKASI | CP Utama | ≥ 1 berkas bukti AKTIF; keanggotaan CP Utama punya KTP & surat AKTIF | org, membership | Membership CP Utama → MENUNGGU_VERIFIKASI (T-CP-03) | ORG_SUBMITTED |
| T-ORG-03 | MENUNGGU_VERIFIKASI → TERVERIFIKASI | Admin +BR-29 | Semua butir wajib CK-ORG LOLOS (termasuk CK-ORG-05); query `cp_memberships` PRIMARY status TERVERIFIKASI | org, membership | — | ORG_VERIFIED |
| T-ORG-07 | TERVERIFIKASI → MENUNGGU_VERIFIKASI | CP Utama | Field inti berubah; perubahan alamat ditolak bila ada shipment tidak-akhir | org, matches DICOCOKKAN, terkait | Matching DICOCOKKAN organisasi → DIBATALKAN (T-MAT-06, `DATA_BERUBAH`), pengajuan & hibah dilepas | ORG_REVERIFICATION_REQUIRED |
| T-ORG-08 | TERVERIFIKASI → DITANGGUHKAN | Admin | alasan | org, matches, shipments | FR-133: DICOCOKKAN dibatalkan; shipment pra-DIKIRIM diberi flag DITAHAN | ORG_SUSPENDED |
| T-ORG-09 | * → NONAKTIF | CP Utama / Sistem | CP Utama: tidak ada transaksi tidak-akhir. Sistem: tidak ada CP aktif | org, requests, matches, shipments | Pengajuan non-DALAM_PROSES → DIBATALKAN; DICOCOKKAN → DIBATALKAN; shipment tidak-akhir → flag ESKALASI | ORG_DEACTIVATED |

Transisi lain (T-ORG-01, 04, 05, 06, 08b, 10) mengikuti SKPL tanpa efek berantai selain notifikasi.

### 2.3 Keanggotaan CP
```mermaid
stateDiagram-v2
  [*] --> DIUNDANG: T-CP-01
  DIUNDANG --> NONAKTIF: T-CP-02 kedaluwarsa/ditarik
  DIUNDANG --> MENUNGGU_VERIFIKASI: T-CP-03 berkas
  MENUNGGU_VERIFIKASI --> TERVERIFIKASI: T-CP-04 CK-CP
  MENUNGGU_VERIFIKASI --> PERLU_REVISI: T-CP-05
  PERLU_REVISI --> MENUNGGU_VERIFIKASI: T-CP-05
  MENUNGGU_VERIFIKASI --> DITOLAK: T-CP-06
  PERLU_REVISI --> DITOLAK: T-CP-06
  DITOLAK --> MENUNGGU_VERIFIKASI: T-CP-08 banding
  TERVERIFIKASI --> NONAKTIF: T-CP-07
  NONAKTIF --> [*]
```
Pendaftar organisasi masuk langsung ke jalur T-CP-03 bersama T-ORG-02 (tanpa DIUNDANG). Alih CP Utama bukan transisi status (event CP_PRIMARY_TRANSFERRED).

### 2.4 Verifikasi Donatur
MENUNGGU_VERIFIKASI ⇄ PERLU_REVISI → TERVERIFIKASI ⇄ DITANGGUHKAN; DITOLAK → MENUNGGU_VERIFIKASI lewat banding (T-DON-01..08). T-DON-07 (tangguhkan) menjalankan efek FR-133 untuk hibah dan matching Donatur.

## 3. Donasi (hibah)

```mermaid
stateDiagram-v2
  [*] --> DIAJUKAN: T-ITM-01
  DIAJUKAN --> TERVERIFIKASI: T-ITM-02 CK-ITM
  DIAJUKAN --> PERLU_REVISI: T-ITM-03
  PERLU_REVISI --> DIAJUKAN: T-ITM-03
  DIAJUKAN --> DITOLAK: T-ITM-04
  PERLU_REVISI --> DITOLAK: T-ITM-04
  DITOLAK --> DIAJUKAN: T-ITM-11 banding
  TERVERIFIKASI --> DALAM_PROSES: T-ITM-05 matching dibuat
  DALAM_PROSES --> TERVERIFIKASI: T-ITM-06 dilepas / sisa
  DALAM_PROSES --> TERSALURKAN: T-ITM-09 SELESAI, sisa 0
  DALAM_PROSES --> TIDAK_TERSEDIA: T-ITM-10 hilang/rusak
  DIAJUKAN --> DITARIK: T-ITM-07
  PERLU_REVISI --> DITARIK: T-ITM-07
  TERVERIFIKASI --> DITARIK: T-ITM-07
  DALAM_PROSES --> DITARIK: T-ITM-07 hanya bila matching DICOCOKKAN, atau pembatalan Donatur alasan barang tidak tersedia
  DIAJUKAN --> KEDALUWARSA: T-ITM-08 makanan
  PERLU_REVISI --> KEDALUWARSA: T-ITM-08
  TERVERIFIKASI --> KEDALUWARSA: T-ITM-08
  DALAM_PROSES --> KEDALUWARSA: T-ITM-08 belum DIKIRIM
```

| Kode | Guard teknis | Efek | Audit |
|---|---|---|---|
| T-ITM-05 | Dipicu T-MAT-01 di transaksi yang sama | Field inti terkunci (service menolak PUT field inti saat DALAM_PROSES) | ITEM_MATCHED |
| T-ITM-06 | Dipicu akhir matching/pengiriman tanpa penyaluran penuh; `qty_total − qty_distributed > 0` | Kembali ke antrean | ITEM_RELEASED |
| T-ITM-08 | Job tiap 1 menit: `kind=MAKANAN AND best_before − now() < 2 jam AND status IN (…)` dan shipment terkait (bila ada) belum DIKIRIM | Matching → DIBATALKAN; shipment → DIBATALKAN (T-SHP-11); pengajuan → TERVERIFIKASI | ITEM_EXPIRED |
| T-ITM-09 | Dipicu T-SHP-14; `qty_distributed = qty_total` setelah ditambah `qty_received` | — | ITEM_DISTRIBUTED |

Catatan TD-26: SKPL FR-024 mengizinkan Donatur mengubah hibah TERVERIFIKASI tetapi tidak menyebut apakah perlu verifikasi ulang. Rancangan: perubahan field inti hibah TERVERIFIKASI → kembali DIAJUKAN (verifikasi ulang); perubahan non-inti (jadwal kesiapan) tidak. Perlu konfirmasi PM (PD-07).

## 4. Permintaan donasi (pengajuan)

```mermaid
stateDiagram-v2
  [*] --> DIAJUKAN: T-REQ-01 kuota
  DIAJUKAN --> TERVERIFIKASI: T-REQ-02 CK-REQ + snapshot skor
  DIAJUKAN --> PERLU_REVISI: T-REQ-03
  PERLU_REVISI --> DIAJUKAN: T-REQ-03
  DIAJUKAN --> DITOLAK: T-REQ-04
  PERLU_REVISI --> DITOLAK: T-REQ-04
  DITOLAK --> DIAJUKAN: T-REQ-09 banding
  TERVERIFIKASI --> DALAM_PROSES: T-REQ-05 matching dibuat
  DALAM_PROSES --> TERVERIFIKASI: T-REQ-06 dilepas / sisa > 0
  DALAM_PROSES --> TERPENUHI: T-REQ-08 sisa 0
  DIAJUKAN --> DIBATALKAN: T-REQ-07
  PERLU_REVISI --> DIBATALKAN: T-REQ-07
  TERVERIFIKASI --> DIBATALKAN: T-REQ-07
  DALAM_PROSES --> DIBATALKAN: T-REQ-07 hanya bila matching DICOCOKKAN
```

| Kode | Guard teknis | Kunci | Efek | Audit |
|---|---|---|---|---|
| T-REQ-01 | Kunci baris organisasi lalu hitung `count(*) WHERE status IN (aktif)` < kuota (atau ada pengecualian banding belum terpakai). Kunci organisasi mencegah dua pengajuan bersamaan melewati kuota | org | — | REQUEST_SUBMITTED |
| T-REQ-02 | CK-REQ wajib lolos | request | `first_verified_at` diisi bila null; snapshot skor `VERIFIKASI` | REQUEST_VERIFIED |
| T-REQ-07 | Bila DALAM_PROSES: matching aktif berstatus DICOCOKKAN | request, match | Matching → DIBATALKAN; hibah → TERVERIFIKASI | REQUEST_CANCELLED |
| T-REQ-08 | Dipicu T-SHP-14; `qty_fulfilled = qty_requested` | — | — | REQUEST_FULFILLED |

## 5. Matching, alokasi, dan persetujuan donasi

**Alokasi** bukan objek terpisah: alokasi = `matches.qty_allocated`, ditetapkan saat T-MAT-01 sebagai `min(tersedia hibah, sisa pengajuan)` dan tidak berubah. **Persetujuan donasi** = transisi T-MAT-02 (DISETUJUI_DONATUR). Pemisahan objek tambahan tidak dibutuhkan karena hanya ada satu alokasi aktif per hibah dan per pengajuan (TD-30).

```mermaid
stateDiagram-v2
  [*] --> DICOCOKKAN: T-MAT-01 Admin, E1-E8 + CK-MAT
  DICOCOKKAN --> DISETUJUI_DONATUR: T-MAT-02 Donatur, dalam tenggat
  DICOCOKKAN --> DITOLAK_DONATUR: T-MAT-03
  DICOCOKKAN --> KEDALUWARSA: T-MAT-04 job tenggat
  DICOCOKKAN --> DIBATALKAN: T-MAT-06 pemicu FR-122 / Admin
  DISETUJUI_DONATUR --> TUNTAS: T-MAT-05 pengiriman SELESAI
  DISETUJUI_DONATUR --> DIBATALKAN: T-MAT-07 pengiriman GAGAL/DIBATALKAN
```

| Kode | Aktor | Guard teknis | Kunci | Efek | Audit |
|---|---|---|---|---|---|
| T-MAT-01 | Admin +BR-29 | Candidate run ≤ 15 menit; pasangan eligible; ulang evaluasi filter E1–E8 di dalam transaksi setelah kunci; CK-MAT wajib lolos; `selectionReason` bila rank ≠ 1; partial unique index | donation, request | Hibah & pengajuan → DALAM_PROSES; `response_deadline` = TO-01/TO-02 | MATCH_CREATED |
| T-MAT-02 | Donatur pemilik | `now() < response_deadline`; status DICOCOKKAN | donation, request, match | Salin `donor_anonymous`, `delivery_method`; buat shipment MENUNGGU_RINCIAN (T-SHP-01); bila M1: DATA_DISCLOSED | MATCH_APPROVED |
| T-MAT-03 | Donatur pemilik | alasan dari daftar | sama | T-REQ-06, T-ITM-06; evaluasi BR-18 (kecuali alasan ongkir) | MATCH_REJECTED |
| T-MAT-04 | Sistem | `now() ≥ response_deadline` | sama | T-REQ-06, T-ITM-06 | MATCH_EXPIRED |
| T-MAT-05 | Sistem (dari T-SHP-14) | — | — | Pemenuhan (§8.2) | MATCH_COMPLETED |
| T-MAT-06 | Sistem/Admin | Pemicu FR-122 | sama | T-REQ-06; T-ITM-06 kecuali hibah menuju KEDALUWARSA/DITARIK | MATCH_CANCELLED |
| T-MAT-07 | Sistem (dari T-SHP-11/12) | — | — | Lihat pengiriman | MATCH_CANCELLED |

Respons Donatur yang tiba bersamaan dengan job kedaluwarsa: keduanya mengunci baris `matches`; yang pertama mendapat kunci menang, yang kedua melihat status bukan DICOCOKKAN → `409 ALREADY_DECIDED` / job melewati.

## 6. Pengiriman

```mermaid
stateDiagram-v2
  [*] --> MENUNGGU_RINCIAN: T-SHP-01
  MENUNGGU_RINCIAN --> SIAP_DIKIRIM: T-SHP-02a M1 tanpa ongkir / T-SHP-03b M2 relawan Rp0
  MENUNGGU_RINCIAN --> MENUNGGU_PERSETUJUAN_ONGKIR: T-SHP-02b M1 ongkir / T-SHP-03 M2
  MENUNGGU_PERSETUJUAN_ONGKIR --> SIAP_DIKIRIM: T-SHP-04 CP setuju
  MENUNGGU_PERSETUJUAN_ONGKIR --> MENUNGGU_RINCIAN: T-SHP-05 tolak/kedaluwarsa
  SIAP_DIKIRIM --> KURIR_DIPESAN: T-SHP-06 M2 pesan, aktual <= disetujui
  SIAP_DIKIRIM --> MENUNGGU_PERSETUJUAN_ULANG: T-SHP-07 biaya naik
  KURIR_DIPESAN --> MENUNGGU_PERSETUJUAN_ULANG: T-SHP-07 biaya naik
  MENUNGGU_PERSETUJUAN_ULANG --> SIAP_DIKIRIM: T-SHP-08 setuju (belum pesan)
  MENUNGGU_PERSETUJUAN_ULANG --> KURIR_DIPESAN: T-SHP-08 setuju (sudah pesan)
  MENUNGGU_PERSETUJUAN_ULANG --> MENUNGGU_RINCIAN: T-SHP-09 tolak/kedaluwarsa
  KURIR_DIPESAN --> SIAP_DIKIRIM: T-SHP-12b kurir gagal jemput
  SIAP_DIKIRIM --> DIKIRIM: T-SHP-10 M1
  KURIR_DIPESAN --> DIKIRIM: T-SHP-10 M2
  DIKIRIM --> DITERIMA: T-SHP-13 CP berizin
  DITERIMA --> SELESAI: T-SHP-14 Admin CK-SHP-05
  KURIR_DIPESAN --> GAGAL: T-SHP-12
  DIKIRIM --> GAGAL: T-SHP-12
  MENUNGGU_RINCIAN --> DIBATALKAN: T-SHP-11
  MENUNGGU_PERSETUJUAN_ONGKIR --> DIBATALKAN: T-SHP-11
  SIAP_DIKIRIM --> DIBATALKAN: T-SHP-11
  KURIR_DIPESAN --> DIBATALKAN: T-SHP-11 Admin
  MENUNGGU_PERSETUJUAN_ULANG --> DIBATALKAN: T-SHP-11
  SELESAI --> [*]
  GAGAL --> [*]
  DIBATALKAN --> [*]
```

| Kode | Aktor | Guard teknis | Efek terkait | Audit |
|---|---|---|---|---|
| T-SHP-01 | Sistem | Dari T-MAT-02 | TO-05 dijadwalkan | SHIPMENT_CREATED |
| T-SHP-02a | Donatur | M1; `mode=ANTAR_SENDIRI` atau (`KURIR_PIHAK_KETIGA` dan `fee_to_org=false`) | CP diberi tahu ETA. Bila kurir pihak ketiga tanpa ongkir: CP diberi tahu "Donatur menyatakan ongkir tidak dibebankan ke organisasi" (PD-01) | SHIPMENT_DETAILS_SET |
| T-SHP-02b | Donatur | M1; `fee_to_org=true`, `amount>0` | Quote DIAJUKAN (T-QUO-01), tenggat TO-03/TO-04 | SHIPMENT_DETAILS_SET, SHIPPING_QUOTE_CREATED |
| T-SHP-03 / 03b | Admin | M2; jasa aktif; `amount>0` kecuali RELAWAN | Quote DIAJUKAN / langsung SIAP_DIKIRIM | SHIPMENT_DETAILS_SET |
| T-SHP-04 | CP `fee.approve` | Quote DIAJUKAN, `now() < deadline`, `version` | Quote DISETUJUI; `approved_fee` | SHIPPING_FEE_APPROVED |
| T-SHP-05 | CP / Sistem | Tolak beralasan / tenggat | Quote DITOLAK/KEDALUWARSA; notifikasi Donatur & Admin dengan pilihan FR-098 | SHIPPING_FEE_REJECTED/EXPIRED |
| T-SHP-06 | Admin (ASA_KITA) / CP `fee.approve` (ORGANISASI) | M2; quote DISETUJUI; `actual_fee ≤ approved_fee`; tidak ada flag DITAHAN | `booking_ref`, kurir | COURIER_BOOKED |
| T-SHP-07 | Admin / Donatur (M1) | Nilai baru > `approved_fee`; status SIAP_DIKIRIM/KURIR_DIPESAN | Quote lama → DIGANTIKAN (T-QUO-05); quote revisi DIAJUKAN; bila sudah dipesan, Admin menahan pesanan di penyedia | SHIPPING_FEE_INCREASED |
| T-SHP-08 | CP `fee.approve` | Quote revisi DIAJUKAN, tenggat | Kembali ke SIAP_DIKIRIM bila `booking_ref` null, ke KURIR_DIPESAN bila ada | SHIPPING_FEE_REAPPROVED |
| T-SHP-09 | CP / Sistem | Tolak / tenggat | Quote revisi DITOLAK/KEDALUWARSA; `booking_ref` dikosongkan dan Admin wajib membatalkan pesanan di penyedia (tugas di antrean); pengiriman **tidak** dapat maju dengan nilai revisi | SHIPPING_FEE_REAPPROVAL_REJECTED |
| T-SHP-10 | Donatur (M1, M2) / Admin (M2) | Bukti ≥ 1; CK-SHP-01..04 lolos (M1 diisi sistem); tidak ada flag DITAHAN; trigger I-3 | ETA → jadwal TO-06; notifikasi CP | SHIPMENT_DISPATCHED |
| T-SHP-11 | Admin / Donatur (sebelum KURIR_DIPESAN) / Sistem | Status pra-DIKIRIM | Quote aktif → DIBATALKAN; matching → DIBATALKAN (T-MAT-07); pengajuan → TERVERIFIKASI; hibah → KEDALUWARSA (pemicu T-ITM-08) / DITARIK (alasan `BARANG_TIDAK_TERSEDIA`) / TERVERIFIKASI | SHIPMENT_CANCELLED |
| T-SHP-12 | Admin | KURIR_DIPESAN/DIKIRIM; alasan | Matching → DIBATALKAN; pengajuan → TERVERIFIKASI; hibah → TERVERIFIKASI (`itemStillAvailable`) / TIDAK_TERSEDIA | SHIPMENT_FAILED |
| T-SHP-12b | Admin | KURIR_DIPESAN; belum DIKIRIM | `booking_ref` null; quote DISETUJUI tetap berlaku | COURIER_BOOKING_CANCELLED |
| T-SHP-13 | CP `receipt.manage` / Admin (hanya penyelesaian laporan kendala dengan bukti CP) | DIKIRIM; `qty_received ≤ qty_allocated` | `receipt_confirmations`; laporan kendala terbuka ditutup | SHIPMENT_RECEIVED |
| T-SHP-14 | Admin +BR-29 | DITERIMA; CK-SHP-05 lolos | T-MAT-05; `qty_fulfilled += qty_received`; `qty_distributed += qty_allocated` (TI-06); pengajuan → TERPENUHI atau TERVERIFIKASI (sisa); hibah → TERSALURKAN atau TERVERIFIKASI (sisa) | SHIPMENT_COMPLETED |

Catatan efek SELESAI dengan `qty_received < qty_allocated` (barang kurang): pemenuhan memakai `qty_received` (yang sungguh diterima), sehingga sisa pengajuan tetap benar. Selisih barang di sisi hibah juga dicatat sebagai tersalurkan sebesar `qty_received`; sisanya kembali tersedia hanya bila Donatur masih memiliki barang. Karena SKPL tidak mengatur ini, rancangan: sisa hibah dikurangi `qty_allocated` (barang sudah keluar dari Donatur) dan selisih dicatat sebagai laporan kendala (TI-06, PD-10).

## 7. Penawaran ongkir

```mermaid
stateDiagram-v2
  [*] --> DIAJUKAN: T-QUO-01
  DIAJUKAN --> DISETUJUI: T-QUO-02 keputusan pertama
  DIAJUKAN --> DITOLAK: T-QUO-03
  DIAJUKAN --> KEDALUWARSA: T-QUO-04
  DISETUJUI --> DIGANTIKAN: T-QUO-05 revisi naik
  DIAJUKAN --> DIBATALKAN: T-QUO-06
  DISETUJUI --> DIBATALKAN: T-QUO-06
```
Paling banyak satu quote DIAJUKAN dan satu DISETUJUI per shipment (partial unique). Penurunan biaya: `actual_fee` dicatat, tidak perlu quote baru.

## 8. Penyelesaian dan kegagalan: tabel efek gabungan

### 8.1 Kombinasi status yang diizinkan (invarian lintas objek)

| Shipment | Match | Pengajuan | Hibah |
|---|---|---|---|
| (tidak ada) | DICOCOKKAN | DALAM_PROSES | DALAM_PROSES |
| MENUNGGU_RINCIAN … DITERIMA | DISETUJUI_DONATUR | DALAM_PROSES | DALAM_PROSES |
| SELESAI | TUNTAS | TERPENUHI atau TERVERIFIKASI (sisa) | TERSALURKAN atau TERVERIFIKASI (sisa) |
| GAGAL | DIBATALKAN | TERVERIFIKASI (atau DIBATALKAN bila organisasi NONAKTIF) | TERVERIFIKASI atau TIDAK_TERSEDIA |
| DIBATALKAN | DIBATALKAN | TERVERIFIKASI | TERVERIFIKASI, KEDALUWARSA, atau DITARIK |

Kombinasi lain dianggap pelanggaran. Ditegakkan oleh: (1) semua perubahan berantai dalam satu transaksi; (2) partial unique index matching aktif; (3) `UNIQUE(match_id)` shipment; (4) trigger I-3; (5) job harian `invariants.check` yang menjalankan query pelanggaran I-1..I-8 dan membuat flag ESKALASI bila ada (seharusnya selalu nol).

### 8.2 Pemenuhan (FR-123)
```
on T-SHP-14(shipment):
  m = shipment.match; r = m.aidRequest; d = m.donation
  r.qty_fulfilled += shipment.qty_received
  d.qty_distributed += m.qty_allocated          // lihat TI-06
  m.status = TUNTAS
  r.status = (r.qty_fulfilled >= r.qty_requested) ? TERPENUHI : TERVERIFIKASI
  d.status = (d.qty_distributed >= d.qty_total) ? TERSALURKAN : TERVERIFIKASI
```

## 9. Pemetaan tampilan 4 langkah

Dihitung oleh fungsi murni `displayStep(request, activeShipment)` sesuai SKPL §7.5. Diuji dengan tabel kombinasi §8.1 (lihat testing).

## 10. Job batas waktu

| Job | Jadwal | Query | Transisi |
|---|---|---|---|
| `match.expire` | 1 menit | `matches WHERE status='DICOCOKKAN' AND response_deadline <= now()` | T-MAT-04 |
| `quote.expire` | 1 menit | `shipping_quotes WHERE status='DIAJUKAN' AND deadline <= now()` | T-QUO-04 + T-SHP-05/09 |
| `food.expire` | 1 menit | §3 T-ITM-08 | T-ITM-08 |
| `shipment.details-escalation` | 5 menit | MENUNGGU_RINCIAN lewat TO-05 | flag ESKALASI (FR-138) |
| `receipt.reminder` | 15 menit | DIKIRIM lewat ETA+24 jam / +72 jam, tanpa laporan kendala terbuka | Notifikasi / flag ESKALASI (FR-135) |
| `invite.expire` | 1 jam | DIUNDANG lewat TO-11 | T-CP-02 |
| `admin-request.expire` | 1 jam | > 7 hari | T-ADM-02 |
| `account.erase` | 15 menit | DALAM_PENGHAPUSAN | T-ACC-08 |
| `retention.run` | Harian 02.00 WIB | §9 keamanan | — |
| `audit.verify` + checkpoint | Harian 03.00 WIB | — | INTEGRITY_CHECKED |
| `invariants.check` | Harian | §8.1 | flag |
| `legal-hold.review` | Harian | `review_by < today` | Antrean Admin |

Setiap job memproses per baris dengan `FOR UPDATE SKIP LOCKED`, sehingga aman bila dua worker berjalan dan bila endpoint sedang mengubah baris yang sama.
