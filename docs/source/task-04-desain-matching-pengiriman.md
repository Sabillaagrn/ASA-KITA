# Task 04 — Desain Matching dan Pengiriman

| Item | Nilai |
|---|---|
| Versi | 0.1 (rancangan) |
| Dasar | SKPL v0.2 §8 (skor & matching), §7.2.7–7.2.8, FR-029..FR-038, FR-090..FR-099, FR-111..FR-113, FR-121..FR-127, FR-134, RD-01..RD-08, RD-11, RD-23 |

---

## 1. Perhitungan skor

### 1.1 Fungsi murni
Modul `scoring` berisi fungsi tanpa efek samping; jam dan konfigurasi disuntikkan.

```ts
// pseudocode (ilustrasi, bukan implementasi)
function computeScore(input: ScoreInput, cfg: ConfigParams, t: Instant): ScoreResult {
  const U = cfg.urgencyValues[input.urgencyVerified ?? input.urgency];          // 100/70/40 (RD-01)
  const n = input.beneficiaries;                                                 // >= 1
  const r = input.vulnerableCountVerified ?? input.vulnerableCount;              // lihat §2.3
  const K = clamp(roundHalfUp(D(100).mul(r).div(n), 0), 0, 100);                // RD-02
  const days = floorDiv(t - input.firstVerifiedAt, 24h);
  const L = min(100, roundHalfUp(D(days).mul(100).div(cfg.lFullDays), 0));      // 30 hari (RD-03)
  const P = max(0, 100 - cfg.pStep * input.n90);                                 // 25, 90 hari (RD-04)
  const sExact = D(cfg.w.U).mul(U).add(D(cfg.w.K).mul(K)).add(D(cfg.w.L).mul(L)).add(D(cfg.w.P).mul(P));
  const sStored = roundHalfUp(sExact, 1);
  return { U, K, L, P, sExact, sStored, sDisplay: roundHalfUp(sStored, 0) };
}
```
- `D()` = `decimal.js` dengan `rounding: ROUND_HALF_UP`, presisi 20 digit. Bobot disimpan sebagai string desimal (`"0.35"`), tidak pernah float.
- Disimpan di DB sebagai `numeric`. Perbandingan peringkat memakai `s_stored` (`numeric(4,1)`).
- **Penggunaan r**: bila Admin belum memverifikasi `vulnerable_count_verified`, pengajuan **tidak dapat** TERVERIFIKASI (CK-REQ-03 wajib), sehingga skor selalu memakai nilai terverifikasi; fallback ke nilai CP hanya untuk pratinjau.
- `n90` dihitung dengan query `count(*) shipments SELESAI` ke organisasi dengan `completed_at ∈ [t−90 hari, t)`.

### 1.2 Kasus uji acuan
Kasus KU-1..KU-8 SKPL §8.7 menjadi *golden test* (testing §3). Contoh KU-1: U=100, n=40, r=37, hari=26, n90=1 → K=93, L=87, P=75, S_eksak=90,6500, S_simpan=90,7, S_tampil=91.

## 2. Filter kelayakan dan data kerentanan

### 2.1 Filter E1–E8 (dijalankan sebelum peringkat)
| Filter | Implementasi |
|---|---|
| E1 | SQL: hibah `status='TERVERIFIKASI'`, tanpa flag aktif `DICURIGAI`; join `donor_profiles.verification_status='TERVERIFIKASI'` |
| E2 | SQL: pengajuan `status='TERVERIFIKASI'`, `qty_requested − qty_fulfilled > 0`; organisasi `TERVERIFIKASI`; tanpa flag |
| E3 | SQL: `catalog_item_id` sama |
| E4 | SQL `NOT EXISTS` keanggotaan CP Donatur di organisasi (status ≠ NONAKTIF); policy BR-29 untuk Admin pemroses |
| E5 | Prefilter SQL bounding box (lat ± Δ, lng ± Δ), lalu haversine di aplikasi (R = 6.371,0 km, `decimal.js`, pembulatan 0,1 km); radius dari konfigurasi |
| E6 | Makanan: `best_before − t ≥ 3 jam` (RD-05) |
| E7 | `min(tersedia, sisa) ≥ 1` |
| E8 | SQL `NOT EXISTS matches` pasangan sama `DITOLAK_DONATUR` dengan `ended_at > t − 30 hari` |

Kandidat yang gagal tetap dicatat di `candidate_entries` dengan `failed_filters` agar Admin dapat melihat alasannya (FR-121).

### 2.2 Pemeringkatan
```
sort eligible by: s_stored DESC, distance_km ASC, first_verified_at ASC, aid_request_id ASC
rank 1 = "Rekomendasi"
```
Urutan total (ID sebagai pemecah seri terakhir) → hasil deterministik. Arah sebaliknya (hibah untuk pengajuan) dan antrean hibah Admin mengikuti SKPL §8.5.

### 2.3 Data kerentanan: definisi, akses, minimisasi, bias (isu wajib 3)
| Aspek | Rancangan |
|---|---|
| Definisi data | Hanya dua angka per pengajuan: n (penerima manfaat) dan r (penerima rentan, satu orang dihitung sekali; kategori rentan SKPL §8.3). **Tidak** ada data per orang, nama penerima manfaat, diagnosis, atau jenis disabilitas |
| Sifat data | Angka agregat bukan data pribadi individu. Namun dokumen pendukung yang diunggah CP dapat memuat data kesehatan/disabilitas (data pribadi spesifik UU PDP). UI meminta CP tidak mengunggah data per orang; dokumen pendukung berklasifikasi `SEDANG`, hanya CP organisasi & Admin |
| Akses | n dan r: CP organisasi dan Admin. Donatur dan publik: **tidak** (Donatur hanya melihat S_tampil, SKPL §9.3; RD-22). Komponen K: hanya Admin |
| Minimisasi | Tidak ada kolom kategori rentan per pengajuan. Bila PM ingin rincian kategori untuk verifikasi, hanya dicatat sebagai hasil butir CK-REQ-03 (lolos/gagal), bukan angka per kategori |
| Risiko bias | (1) Organisasi dapat menggelembungkan r → mitigasi: verifikasi Admin + kalibrasi beralasan + riwayat; (2) K mengutamakan organisasi yang melayani kelompok rentan (disengaja oleh rumus), tetapi dapat merugikan organisasi kecil di wilayah yang kurang terdata → P (pemerataan) dan L (lama menunggu) menyeimbangkan; (3) Kategori rentan bersifat biner per orang dan tidak membedakan tingkat kebutuhan |
| Pemantauan | KPI Admin bulanan: distribusi S, rata-rata K, dan jumlah penyaluran per kategori organisasi & kecamatan; deviasi besar dibahas PM sebelum mengubah konfigurasi (TI-08). Perubahan bobot hanya lewat versi konfigurasi baru beralasan |

## 3. Snapshot, versi algoritma, dan parameter

| Elemen | Rancangan |
|---|---|
| Versi konfigurasi | `config_versions` immutable; `params` divalidasi skema JSON; `assumptions` mencantumkan RD yang masih default |
| Versi algoritma | Konstanta `ALGORITHM_VERSION` (mis. `score-v1`) disimpan di setiap snapshot; perubahan rumus = versi algoritma baru + revisi SKPL |
| Snapshot skor | Setiap evaluasi menulis `score_snapshots` (input, komponen, S, `config_version_id`, `algorithm_version`, `evaluated_at`) |
| Snapshot kandidat | `candidate_runs` + `candidate_entries` (termasuk yang gagal filter) |
| Snapshot matching | `matches.score_snapshot_id` dan `candidate_run_id` tetap; Donatur melihat S_tampil dari snapshot ini |
| Reproduksi | Endpoint Admin `POST /admin/score-replays` (hanya baca) menghitung ulang dari `inputs` + versi → harus identik dengan snapshot (uji otomatis harian pada sampel) |
| Kedaluwarsa kandidat | `valid_until` = +15 menit; konfirmasi matching memakai run lama ditolak `410` |
| Pengubahan parameter | Admin `KELOLA_KONFIGURASI` membuat versi, Admin lain mengaktifkan (TD-27/PD-08); berlaku untuk evaluasi berikutnya; snapshot lama tetap |

Nilai bawaan dimuat dari SKPL sebagai config version 1, semua berlabel asumsi: RD-01 (U), RD-02 (K), RD-03 (L), RD-04 (P), RD-05 (radius 25/10 km, makanan ≥ 3 jam, item sama), RD-06 (alokasi), RD-07 (kuota 2), RD-08 (TO-01..TO-12), RD-17j (jeda 30 hari), RD-18 (bias 2).

## 4. Alokasi parsial

- `qty_allocated = min(qty_total − qty_distributed, qty_requested − qty_fulfilled)` dihitung **ulang di dalam transaksi** T-MAT-01 setelah kedua baris terkunci (bukan dari nilai run).
- Hanya satu matching aktif per hibah dan per pengajuan, sehingga tidak ada dua alokasi yang bersaing atas unit yang sama.
- Setelah SELESAI, sisa kedua sisi kembali TERVERIFIKASI dan dapat dicocokkan lagi (RD-06). Contoh KU-5: hibah 50, sisa pengajuan 20 → alokasi 20; hibah kembali dengan 30.

## 5. Kuota dan batas waktu

| Hal | Implementasi |
|---|---|
| Kuota 2 pengajuan aktif (RD-07) | Kunci baris organisasi saat T-REQ-01, hitung pengajuan berstatus aktif, bandingkan dengan `params.quota`. Pengecualian banding "Kebutuhan mendesak" diberi id dan dipakai sekali (`quota_exception_appeal_id` U) |
| Tenggat matching | `response_deadline` = TO-01 (barang 72 jam) atau TO-02 (makanan `min(2 jam, sisa_layak − 2 jam)`) dihitung saat T-MAT-01 dan disimpan |
| Tenggat ongkir | `deadline` = TO-03/TO-04 disimpan di quote |
| Eskalasi | TO-05, TO-06 via job (state machine §10) |
| Jam | Semua perhitungan memakai `Clock` server (UTC); tampilan dikonversi ke WIB di klien |

## 6. Konsistensi saat proses bersamaan

### 6.1 Lapisan pertahanan
1. **Row lock** `SELECT … FOR UPDATE` atas objek yang diubah, urutan kunci baku (state machine §1.2).
2. **Re-validasi setelah kunci**: status & filter dicek ulang dari data terkunci, bukan dari data yang dibaca sebelumnya.
3. **Constraint DB** sebagai jaring terakhir: partial unique matching aktif, satu quote DIAJUKAN/DISETUJUI, `UNIQUE(match_id)` shipment, CHECK qty.
4. **Optimistic version**: klien mengirim `version`; berbeda → `409 VERSION_CONFLICT`.
5. **Idempotency-Key**: pengiriman ulang permintaan yang sama tidak membuat dua objek.

### 6.2 Skenario

| Skenario | Yang terjadi |
|---|---|
| Dua Admin mencocokkan **pengajuan yang sama** dengan dua hibah berbeda | Keduanya mengunci hibah masing-masing, lalu mengunci pengajuan yang sama → Admin kedua menunggu; setelah Admin pertama commit, Admin kedua melihat pengajuan DALAM_PROSES → `409 ACTIVE_MATCH_EXISTS`. Bila re-validasi terlewat karena bug, partial unique index menolak insert |
| Dua Admin mencocokkan **hibah yang sama** ke dua pengajuan | Simetris: kunci hibah diambil lebih dulu, yang kedua gagal |
| Donatur menyetujui tepat saat job kedaluwarsa | Kunci `matches`; pemenang pertama; yang kedua 409/skip |
| Dua CP menyetujui/menolak quote bersamaan | Kunci `shipping_quotes`; keputusan pertama berlaku (FR-094), kedua `409 ALREADY_DECIDED` |
| CP menyetujui quote saat Admin merevisi biaya | Kunci shipment lalu quote; bila revisi menang, quote lama DIGANTIKAN dan persetujuan CP ditolak; bila persetujuan menang, revisi membuat quote baru dari status SIAP_DIKIRIM |
| CP membuat dua pengajuan bersamaan saat kuota tersisa 1 | Kunci baris organisasi menserialkan; yang kedua `409 QUOTA_EXCEEDED` |
| Organisasi ditangguhkan saat Admin membuat matching | Penangguhan mengunci organisasi; T-MAT-01 membaca organisasi dengan `FOR SHARE` setelah kunci hibah/pengajuan → melihat DITANGGUHKAN → gagal E2 |
| Hibah makanan kedaluwarsa saat Donatur menandai dikirim | Keduanya mengunci shipment; bila dispatch menang, T-ITM-08 tidak berlaku (sudah DIKIRIM); bila job menang, dispatch 409 |

## 7. Alur dua metode pengiriman

### 7.1 Metode 1 — dikirim Donatur
```mermaid
sequenceDiagram
  participant D as Donatur
  participant S as Sistem
  participant C as CP berizin
  D->>S: Setujui matching (METODE_1)
  S-->>D: Nama, alamat organisasi, nama & WA CP Utama
  S->>S: Shipment MENUNGGU_RINCIAN
  alt Antar sendiri / kurir tanpa ongkir bagi organisasi
    D->>S: Rincian (feeToOrg=false)
    S->>S: SIAP_DIKIRIM
    S-->>C: Info ETA + pernyataan "ongkir tidak dibebankan"
  else Kurir pihak ketiga, ongkir dibayar organisasi
    D->>S: Rincian (feeToOrg=true, nilai)
    S->>S: MENUNGGU_PERSETUJUAN_ONGKIR + quote
    S-->>C: WA + push: rincian ongkir, tenggat
    alt CP setuju
      C->>S: Approve
      S->>S: SIAP_DIKIRIM
    else CP tolak / tenggat lewat
      C->>S: Reject
      S->>S: MENUNGGU_RINCIAN
      S-->>D: Pilihan: ubah rincian, ganti ke Metode 2, batal
    end
  end
  D->>S: Dispatch + bukti
  S->>S: DIKIRIM
  S-->>C: Notifikasi (tanpa identitas Donatur bila anonim)
```

### 7.2 Metode 2 — dibantu ASA KITA
```mermaid
sequenceDiagram
  participant A as Admin
  participant S as Sistem
  participant C as CP berizin
  participant K as Penyedia kurir (di luar sistem)
  S->>S: Shipment MENUNGGU_RINCIAN (M2)
  A->>S: Jasa kirim + estimasi + cara bayar
  S->>S: MENUNGGU_PERSETUJUAN_ONGKIR
  S-->>C: Rincian estimasi, tenggat
  C->>S: Approve
  S->>S: SIAP_DIKIRIM
  alt Jasa mendukung bayar di tujuan
    A->>K: Pesan kurir (manual)
    A->>S: bookingRef, kurir, actualFee
  else Tidak mendukung (RD-11)
    C->>K: Organisasi memesan sendiri, didampingi Admin
    C->>S: bookingRef, actualFee
  end
  alt actualFee <= disetujui
    S->>S: KURIR_DIPESAN
  else actualFee > disetujui
    S->>S: MENUNGGU_PERSETUJUAN_ULANG + quote revisi
    S-->>C: Minta persetujuan ulang
    alt Setuju
      C->>S: Approve
      S->>S: KURIR_DIPESAN
    else Tolak / lewat tenggat
      S->>S: MENUNGGU_RINCIAN; tugas Admin batalkan pesanan
    end
  end
  A->>S: Dispatch + bukti serah ke kurir
  S->>S: DIKIRIM
```

## 8. Persetujuan biaya dan persetujuan ulang

| Aturan | Penegakan |
|---|---|
| Tidak ada dispatch/pesan kurir tanpa persetujuan bila ada ongkir (BR-12) | Guard T-SHP-06/T-SHP-10 + trigger I-3 |
| Kenaikan berapa pun → persetujuan ulang (BR-13) | Perbandingan `numeric` tepat: `new > approved` (selisih Rp1 memicu) |
| Revisi ditolak → tidak dikirim dengan biaya itu | T-SHP-09 kembali ke MENUNGGU_RINCIAN; quote revisi DITOLAK tidak dapat dipakai; quote baru wajib dibuat |
| Keputusan pertama berlaku | Kunci quote + status DIAJUKAN |
| Selisih setelah DIKIRIM | `PUT payment-status` dengan `paidAmount > approved_fee` → laporan SELISIH_ONGKIR (FR-134); status pengiriman tidak berubah |
| Tidak ada uang di sistem | Tidak ada field rekening/saldo; `payment_status` hanya catatan |

### 8.1 Analisis RD-23 vs aturan ongkir Metode 1 (isu wajib 1)
- **Aturan yang dibandingkan**: (a) SKPL A3/BR-12/FR-091: pada Metode 1, bila kurir pihak ketiga menimbulkan ongkir **bagi organisasi**, ongkir wajib disetujui CP sebelum dikirim. (b) RD-23: Donatur yang secara sukarela menanggung ongkir Metode 1 **tidak dimodelkan**; ia memilih "tanpa ongkir bagi organisasi" (T-SHP-02a).
- **Kesimpulan**: keduanya **konsisten**. RD-23 hanya mengatur biaya yang ditanggung Donatur sendiri (di luar sistem), sedangkan aturan (a) mengatur biaya yang dibebankan ke organisasi. Sistem tidak perlu tahu siapa membayar selain "apakah organisasi dibebani".
- **Celah yang ditemukan**: deklarasi `feeToOrg=false` hanya berdasarkan pernyataan Donatur. Bila kurir ternyata meminta bayar di tujuan, organisasi baru tahu saat barang tiba (setelah DIKIRIM) dan aturan "persetujuan sebelum pengiriman" tidak terpenuhi secara faktual.
- **Rekomendasi teknis (tanpa mengubah SKPL)**: (1) Donatur wajib mencentang pernyataan "Ongkir sudah saya bayar / tidak ditagihkan ke penerima" yang dicatat; (2) CP menerima pemberitahuan pernyataan tersebut; (3) CP berhak menolak membayar di tujuan dan melaporkannya lewat FR-134 (laporan selisih dengan nilai disetujui Rp0); (4) Admin menindaklanjuti dan dapat menandai Donatur (FR-106).
- **Keputusan PM (PD-01)**: setujui rekomendasi di atas sebagai penjelasan implementasi FR-091/FR-134, atau minta revisi SKPL agar Metode 1 dengan kurir pihak ketiga **selalu** membuat penawaran (nilai Rp0 bila Donatur menanggung) sehingga CP selalu melihat dan mengonfirmasi sebelum dikirim. Saya merekomendasikan opsi pertama karena tidak menambah langkah bagi CP untuk kasus paling umum.

## 9. Pengiriman gagal atau dibatalkan

| Kasus | Transisi | Efek |
|---|---|---|
| Donatur batal sebelum kurir dipesan | T-SHP-11 | Matching DIBATALKAN; pengajuan TERVERIFIKASI; hibah TERVERIFIKASI atau DITARIK (alasan barang tidak tersedia) |
| Admin batal (mis. penangguhan) | T-SHP-11 | Sama; pesanan kurir (bila ada) dibatalkan Admin di penyedia |
| Makanan kedaluwarsa | T-ITM-08 → T-SHP-11 | Hibah KEDALUWARSA |
| Kurir gagal jemput, akan dipesan ulang | T-SHP-12b | Kembali SIAP_DIKIRIM, persetujuan tetap berlaku |
| Barang hilang/rusak/alamat tak terjangkau | T-SHP-12 | GAGAL; hibah TIDAK_TERSEDIA atau TERVERIFIKASI; ongkir yang sudah dibayar dicatat; tanggung jawab kehilangan di luar sistem (RD-13) |
| Laporan kendala setelah DIKIRIM | FR-049 → Admin memutus DITERIMA (qty diterima) atau GAGAL | Sesuai pilihan |

Matching yang dibatalkan karena pengiriman gagal **tidak** dihitung sebagai penolakan Donatur untuk aturan bias (BR-14, BR-18).
