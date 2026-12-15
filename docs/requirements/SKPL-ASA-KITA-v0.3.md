# Spesifikasi Kebutuhan Perangkat Lunak (SKPL)
# ASA KITA — Aksi Sosial dan Kemanusiaan Kita

| Item | Nilai |
|---|---|
| Versi | **0.3 (FINAL)** |
| Tanggal | 15 Desember 2026 |
| Disusun oleh | Tim ASA KITA |
| Pemilik keputusan | Tim Proyek ASA KITA (kelompok UAS) |
| Dasar | SKPL v0.2; Task 02 (audit kualitas); Task 04 (desain teknis); implementasi backend Task 05; keputusan PM A1–A9, P1-01 s.d. P1-17, P2-01 s.d. P2-10; keputusan tim PD-01 s.d. PD-11 dan PD-12 s.d. PD-15 (15 Des 2026, §17.2) |
| Status | **Final, disetujui Tim Proyek ASA KITA (kelompok UAS) pada 15 Desember 2026** (§17.4). Nilai bertanda **[Default RD-xx]** ditetapkan sebagai nilai berlaku (konfigurasi skor dan operasional versi 1) dan tetap dapat diubah lewat konfigurasi berversi (FR-060). |

## Riwayat dokumen

| Versi | Tanggal | Perubahan |
|---|---|---|
| 0.1 | 14 Des 2026 | Draf pertama dari Task 01, 01B, 01C dan keputusan PM |
| 0.2 | 14 Des 2026 | Integrasi keputusan PM A1–A9; perbaikan 6 BLOCKER, 18 MAJOR, 12 MINOR dari Task 02; izin CP utama/operasional; daftar periksa Admin; spesifikasi skor dan matching deterministik; state machine lengkap termasuk pengiriman dan ongkir; kebijakan dokumen sensitif, retensi, legal hold, dan audit; kriteria penerimaan terukur; traceability baru |
| 0.3 | 15 Des 2026 | **Final.** Penyelarasan dengan implementasi backend Task 05; klarifikasi FR-003, FR-014, FR-049, FR-055, FR-061, FR-127; keputusan PD-01..PD-15 ditetapkan; kriteria penerimaan dikaitkan ke test otomatis (§16); status implementasi per kebutuhan (§17); persetujuan tim |

## Daftar isi

1. Pendahuluan
2. Deskripsi Umum
3. Keputusan yang Berlaku dan Aturan Bisnis
4. Kebutuhan Fungsional
5. Use Case
6. Hak Akses (RBAC)
7. Siklus Status
8. Spesifikasi Skor & Matching
9. Data, Visibilitas, dan Retensi
10. Notifikasi, Audit, Data Sensitif, dan Daftar Periksa
11. Antarmuka Eksternal
12. Kebutuhan Non-Fungsional
13. Matriks Keterlacakan
14. Nilai Bawaan dan Keputusan Residual
15. Lampiran: Alias, Penggabungan, dan Kebutuhan yang Dikeluarkan
16. Kriteria Penerimaan dan Bukti Pengujian
17. Status Implementasi, Keputusan Final, dan Persetujuan

---

## 1. Pendahuluan

### 1.1 Tujuan dokumen
Dokumen ini adalah **sumber kebenaran kebutuhan** ASA KITA versi MVP untuk tahap Technical Design (arsitektur, desain basis data, kontrak API) dan implementasi backend. Dokumen ini tidak menetapkan stack teknologi, skema basis data final, atau kontrak API final.

### 1.2 Lingkup produk (keputusan PM A9)
ASA KITA adalah PWA nirlaba untuk **pencocokan donasi barang fisik** (termasuk makanan layak konsumsi sebagai barang fisik) antara **Donatur** dan **organisasi penerima**, melalui verifikasi dan pemeriksaan silang oleh **Admin**.

**Dalam lingkup MVP**
1. Akun dan verifikasi Donatur.
2. Organisasi penerima dan pengelolaan Contact Person (CP).
3. Verifikasi dan pemeriksaan silang oleh Admin.
4. Katalog donasi.
5. Pengelolaan kebutuhan (pengajuan) organisasi.
6. Matching.
7. Koordinasi pengiriman dan ongkir.
8. Audit dan administrasi operasional.
9. Dasbor transparansi agregat (pendukung audit dan akuntabilitas publik, sudah disetujui sejak P2-09).

**Di luar lingkup**: donasi uang, penggalangan dana, bantuan keuangan, zakat, payment gateway, pemrosesan pembayaran (termasuk ongkir), integrasi API kurir, akun Relawan/Mitra Pendukung, peringkat atau profil publik Donatur, dan perluasan lingkup lain tanpa persetujuan PM.

### 1.3 Definisi

| Istilah | Definisi |
|---|---|
| **Organisasi** | Lembaga/komunitas mitra penerima bantuan; tidak harus berbadan hukum |
| **CP** | Contact Person: orang yang mewakili organisasi dengan akun sendiri |
| **CP Utama** | CP pemilik organisasi di sistem; satu per organisasi; memegang tindakan sensitif |
| **CP Operasional** | CP terverifikasi selain CP Utama; hanya memegang izin yang diberikan eksplisit oleh CP Utama |
| **Izin CP** | Hak operasional yang dapat diberikan ke CP Operasional: `KELOLA_PENGAJUAN`, `KELOLA_PENERIMAAN`, `SETUJUI_ONGKIR` |
| **Donatur** | Orang yang mendaftarkan hibah barang; dapat memilih anonim terhadap organisasi |
| **Admin** | Pengelola ASA KITA. Memiliki izin dasar dan dapat diberi **izin khusus Admin** (§6.3) |
| **Mitra Pendukung / Relawan** | Data master pendukung verifikasi lapangan dan distribusi; tanpa akun |
| **Pengajuan** | Kebutuhan barang yang diajukan organisasi |
| **Hibah** | Barang (termasuk makanan) yang ditawarkan Donatur |
| **Matching** | Pasangan satu hibah dengan satu pengajuan untuk satu alokasi jumlah |
| **Pengiriman** | Pelaksanaan penyaluran setelah Donatur menyetujui matching |
| **Metode 1** | Donatur mengirim sendiri; ASA KITA tidak mengatur kurir |
| **Metode 2** | ASA KITA (Admin) membantu mengatur kurir; ongkir ditanggung organisasi |
| **Penawaran Ongkir** | Catatan nilai ongkir yang diajukan untuk disetujui organisasi (estimasi atau revisi) |
| **Skor S** | Skor kebutuhan pengajuan, §8 |
| **Snapshot** | Salinan nilai input dan hasil perhitungan pada waktu tertentu, dipakai agar hasil dapat diulang dan dijelaskan |
| **Legal hold** | Penahanan penghapusan data karena sengketa/pemeriksaan |
| **Data pribadi** | Sesuai UU No. 27/2022 (PDP) |
| **[Default RD-xx]** | Nilai bawaan yang berlaku dan dapat dikonfigurasi, menunggu tinjauan PM (§14) |

### 1.4 Referensi
S1 Laporan ICT & Islam; S2 Proposal ASA KITA; D2–D6 diagram alur; F Figma "ICT - Islam" (acuan UI, dibaca saja); T01, T01B, T01C (analisis); T02 (`task-02-skpl-quality-review.md`); T03 (`task-03-decision-resolution-matrix.md`, `task-03-residual-decision-register.md`, `task-03-skpl-consistency-review.md`); T04 (`docs/source/task-04-*.md`: arsitektur, desain database, keamanan/RBAC, matching & pengiriman, state machine, kontrak API, traceability, register keputusan teknis, strategi testing); kontrak API hasil implementasi `docs/api/openapi.yaml`; keputusan implementasi `docs/architecture/decisions.md` (KI-01..KI-11).

### 1.5 Konvensi
- **Harus** = wajib; **sebaiknya** = dianjurkan. Prioritas: **Must** (wajib MVP), **Should** (diupayakan MVP), **Could** (boleh ditunda).
- ID lama dipertahankan. ID baru di v0.2: FR-116 s.d. FR-139, BR-19 s.d. BR-30, NFR-029 s.d. NFR-034, CK-xxx (butir periksa), TO-xx (batas waktu), RD-xx (residual).
- Kriteria penerimaan ditulis dalam format **Diberikan / Ketika / Maka** atau sebagai pernyataan yang dapat diuji.
- Nama status ditulis HURUF_BESAR dalam bahasa Indonesia dan merupakan nama kerja. Kode event audit ditulis dalam bahasa Inggris HURUF_BESAR (mis. SHIPMENT_DISPATCHED) karena dipakai sebagai kode teknis; padanannya ada di tabel transisi §7.2.
- Istilah baku: **Admin** (sinonim "Kurator" di sumber tidak dipakai); hasil pemeriksaan butir: **lolos / gagal / tidak berlaku**; keputusan verifikasi: **TERVERIFIKASI / PERLU_REVISI / DITOLAK**; status verifikasi Donatur disebut **Verifikasi Donatur**.
- Asal ID FR-107 s.d. FR-115 (lahir di v0.1) dan FR-116 s.d. FR-139 (lahir di v0.2) tercantum di kolom Dasar (keputusan PM atau temuan Task 02).
- v0.3 tidak menambah ID FR baru. Perubahan v0.3 ditandai **[v0.3]** di tempatnya. Keputusan baru memakai ID PD-xx (§17.2) dan kriteria penerimaan memakai ID AC-xx (§16).

---

## 2. Deskripsi Umum

### 2.1 Perspektif produk
Klien PWA (mobile-first untuk Donatur dan CP, desktop untuk Admin) berkomunikasi dengan backend melalui RESTful API. Backend memakai basis data relasional, penyimpanan objek terenkripsi untuk berkas, WhatsApp Gateway dan Web Push untuk notifikasi, serta layanan geocoding. Tidak ada integrasi pembayaran atau API kurir.

### 2.2 Modul

| Modul | Fungsi |
|---|---|
| M01 Identitas & Akses | Akun, OTP WA, login, reset sandi, peran ganda, penguncian |
| M02 Organisasi & CP | Profil organisasi, keanggotaan CP, CP Utama, izin CP |
| M03 Verifikasi & Cross-check | Verifikasi Donatur/organisasi/CP/pengajuan/hibah, daftar periksa, penandaan, penangguhan |
| M04 Pengajuan | Pengajuan, kuota, revisi, pembatalan, sisa kebutuhan |
| M05 Hibah | Hibah barang/makanan, metode kirim, penarikan, kedaluwarsa makanan |
| M06 Skor | Perhitungan, snapshot, kalibrasi |
| M07 Matching | Kandidat deterministik, rekomendasi, keputusan Donatur, invalidasi |
| M08 Pengiriman & Ongkir | Rincian kirim, penawaran ongkir, persetujuan/ulang, pemesanan kurir, dispatch |
| M09 Penerimaan & Penyelesaian | Konfirmasi, kendala, gagal, selesai |
| M10 Banding & Laporan | Banding, laporan penyalahgunaan |
| M11 Notifikasi | WhatsApp, Web Push, dalam aplikasi |
| M12 Berkas & Dokumen Sensitif | Unggah, akses aman, retensi, legal hold |
| M13 Audit | Audit log pseudonim berantai hash, riwayat perubahan yang dapat diredaksi |
| M14 Transparansi & Laporan | Dasbor publik, KPI Admin |
| M15 Data Master & Konfigurasi | Katalog, wilayah, Mitra Pendukung, Relawan, Jasa Kirim, konfigurasi berversi |
| M16 Privasi Pengguna | Consent, ubah data, riwayat akses, hapus akun |

### 2.3 Pengguna

| Pengguna | Perangkat | Catatan |
|---|---|---|
| Donatur | Ponsel | Dapat anonim terhadap organisasi |
| CP Utama, CP Operasional | Ponsel | Mewakili organisasi |
| Admin | Desktop | Setiap tindakan diaudit; izin khusus diberikan eksplisit |
| Publik | Peramban | Hanya agregat |
| Sistem | — | Job terjadwal dan perhitungan otomatis |

### 2.4 Batasan
1. Tidak ada penanganan uang dalam bentuk apa pun (BR-11, NFR-025).
2. Ongkir ditanggung organisasi dan dibayar di luar sistem (BR-12).
3. Kepatuhan UU PDP (NFR-005).
4. Halaman utama < 3 detik pada profil jaringan 4G yang ditetapkan di NFR-011.
5. Bahasa antarmuka Indonesia yang santun (NFR-021, NFR-024).

### 2.5 Asumsi dan ketergantungan

| No | Asumsi/ketergantungan | Bila tidak terpenuhi | Rujukan |
|---|---|---|---|
| 1 | Donatur dan CP memiliki WhatsApp aktif | Tidak dapat registrasi | FR-061 |
| 2 | Tersedia WhatsApp Gateway | OTP dan pesan penting tidak terkirim. **[v0.3]** Selama penyedia belum ditetapkan, sistem memakai pengirim simulasi yang hanya boleh dipakai di development/demo (PD-04) | RD-12, PD-04 |
| 3 | Jasa kirim Metode 2 mendukung pembayaran oleh penerima, atau organisasi dapat memesan sendiri | Varian pemesanan oleh organisasi dipakai | RD-11, FR-124 |
| 4 | Layar baru dirancang desainer sesuai §11.1 | Implementasi klien tertunda; backend tidak terhambat | §11.1 |
| 5 | Minimal dua Admin aktif selama uji coba; **[v0.3] minimal tiga Admin aktif sebelum production** | Banding tidak dapat diputus (BR-16); permintaan empat-mata dapat buntu | RD-14, PD-03 |

---

### 2.6 Arsitektur implementasi [v0.3]

- Backend berupa *modular monolith* (NestJS 11, PostgreSQL 16) dengan satu RESTful API berprefiks `/api/v1` dan satu proses **worker** (pg-boss) untuk job terjadwal (batas waktu, outbox notifikasi, retensi, verifikasi audit).
- Klien PWA terpisah dan hanya berkomunikasi melalui API (NFR-018). Kontrak API dihasilkan dari kode (`docs/api/openapi.yaml`) sehingga tidak menyimpang dari implementasi.
- Format respons seragam: sukses `{ success: true, data, meta: { requestId, pagination? } }`; error `{ success: false, error: { code, message, details }, meta: { requestId } }`. Daftar kode error: `docs/api/api-error-catalog.md`.
- Setiap POST terautentikasi wajib membawa header `Idempotency-Key` (NFR-026, FR-079). Perubahan status memakai nomor `version` optimistik; konflik dijawab 409.

---

## 3. Keputusan yang Berlaku dan Aturan Bisnis

### 3.1 Keputusan PM dan tempat penerapannya

| Keputusan | Ringkasan | Diterapkan di |
|---|---|---|
| **A1** Organisasi penerima | Penerima = organisasi; banyak CP; verifikasi organisasi dan CP terpisah tetapi terkait; organisasi hanya dapat disetujui bila ada ≥ 1 CP terverifikasi | BR-01, BR-19; FR-080–FR-086, FR-119; §7.2 T-ORG; UC-03, UC-06 |
| **A2** Peran dan izin CP | CP Utama memegang kepemilikan dan tindakan sensitif; CP Operasional hanya memegang izin yang diberikan eksplisit | BR-20; FR-118; §6.2; UC-07, UC-16, UC-19, UC-22 |
| **A3** Metode kirim | Metode 1 dikelola Donatur; bila kurir pihak ketiga menimbulkan ongkir, ongkir diungkap dan disetujui organisasi sebelum dikirim. Metode 2 diatur Admin; organisasi menyetujui estimasi sebelum kurir dipesan; kenaikan biaya berapa pun memerlukan persetujuan ulang; penolakan revisi menghentikan pengiriman dengan biaya itu. Tanpa pemrosesan pembayaran | BR-12, BR-13, BR-21, BR-22; FR-090–FR-099, FR-124–FR-126; §7.2 T-SHP, T-QUO; UC-13–UC-18 |
| **A4** Cross-check Admin | Daftar periksa eksplisit untuk Donatur, organisasi, hibah, pengajuan, matching, pengiriman; wajib sebelum matching difinalkan | BR-23; FR-120; §10.4 |
| **A5** Anonimitas Donatur | Donatur dapat anonim terhadap organisasi; Admin berizin dapat mengakses identitas; layar dan API untuk organisasi tidak boleh mengungkap identitas; hanya data yang diperlukan untuk pengiriman yang dibuka | BR-08, BR-24; FR-041, FR-136; §6, §9.3; NFR-027 |
| **A6** Algoritma matching | Deterministik, dapat dijelaskan, terdokumentasi penuh | BR-25; §8; FR-029, FR-031, FR-121, FR-122, FR-123 |
| **A7** Lifecycle pengiriman | Semua transisi pengiriman eksplisit dan konsisten dengan matching/pengajuan/hibah | §7.2, §7.3 |
| **A8** Data sensitif dan audit | Akses dokumen terbatas; retensi, penghapusan, legal hold; audit tanpa dokumen identitas/rahasia/data pribadi yang tidak perlu | BR-26–BR-28; FR-026, FR-128–FR-130; §9.4, §10.2–10.3 |
| **A9** Lingkup | MVP donasi barang fisik; tanpa uang | §1.2 |
| P1-01 s.d. P1-17, P2-01 s.d. P2-10 | Keputusan Task 01C | Tetap berlaku kecuali disempurnakan A1–A9 (lihat kolom catatan di T03 matriks) |

**Penyempurnaan atas keputusan lama oleh A1–A9**
- P1-08 "toleransi selisih ongkir" **diganti** A3: kenaikan berapa pun memerlukan persetujuan ulang.
- P1-11 "nilai komponen skor TBD" **diganti** A6: nilai default lengkap di §8.
- P1-15 "satu peran Admin" **disempurnakan** A5/A8: satu peran Admin dengan izin khusus yang diberikan eksplisit.
- P1-06 "ongkir pada metode 1 TBD" **dijawab** A3.

### 3.2 Aturan bisnis

| ID | Aturan | Ditegakkan oleh |
|---|---|---|
| BR-01 | Hanya akun yang terverifikasi yang dapat bertransaksi: hibah hanya masuk matching bila Donatur TERVERIFIKASI; pengajuan hanya dapat dibuat bila organisasi TERVERIFIKASI dan CP pembuat TERVERIFIKASI | FR-100, FR-086, §8.5 E1–E2 |
| BR-02 | Satu organisasi hanya terdaftar sekali sebagai organisasi aktif; Admin memeriksa kandidat duplikat organisasi dan CP. NIK tidak disimpan | FR-089, CK-ORG-04 |
| BR-03 | Barang harus layak pakai; makanan belum kedaluwarsa, halal, tersegel, sisa waktu layak ≥ 2 jam saat didaftarkan dan saat dicocokkan | FR-020, FR-021, CK-ITM |
| BR-04 | Identitas organisasi (nama, alamat, CP) tidak terlihat oleh Donatur sebelum Donatur menyetujui matching; sesudahnya hanya data yang diperlukan untuk metode kirim | FR-035, FR-036, §9.3 |
| BR-05 | Donatur merespons matching dalam TO-01 (barang) atau TO-02 (makanan); bila lewat, matching KEDALUWARSA dan pengajuan/hibah kembali tersedia | FR-038, T-MAT-04 |
| BR-06 | Pengiriman hanya dapat SELESAI bila ada bukti kirim, konfirmasi penerimaan oleh CP berizin, dan verifikasi Admin | FR-046, T-SHP-14 |
| BR-07 | Organisasi dapat memiliki paling banyak **2 pengajuan aktif** [Default RD-07]; pengecualian darurat melalui banding jenis "Kebutuhan mendesak" | FR-013, FR-014 |
| BR-08 | Donatur dapat memilih anonim terhadap organisasi; identitasnya hanya dapat diakses Admin dengan izin `AKSES_IDENTITAS_DONATUR` | FR-041, FR-131 |
| BR-09 | Dilarang mengunggah konten yang mempermalukan penerima manfaat, menyebarkan data pribadi tanpa izin, atau mempromosikan Donatur | FR-015, FR-048 |
| BR-10 | Setiap tindakan Admin dan setiap transisi status tercatat di audit log yang tidak dapat diubah | FR-054, FR-073 |
| BR-11 | ASA KITA tidak menerima, menyimpan, menyalurkan, atau memproses uang, termasuk ongkir | FR-096, NFR-025 |
| BR-12 | Ongkir ditanggung organisasi. Bila ada ongkir (Metode 1 dengan kurir pihak ketiga berbayar, atau Metode 2), barang tidak boleh dikirim dan kurir Metode 2 tidak boleh dipesan sebelum penawaran ongkir DISETUJUI CP berizin | FR-094, T-SHP-04, T-SHP-07 |
| BR-13 | Bila biaya aktual melebihi penawaran yang disetujui **berapa pun selisihnya**, pengiriman ditahan sampai penawaran revisi disetujui | FR-095, T-SHP-08 |
| BR-14 | Penolakan atau kedaluwarsa penawaran ongkir tidak menutup pengajuan dan tidak dihitung sebagai penolakan Donatur untuk aturan bias | FR-098, FR-039 |
| BR-15 | Admin tidak mengubah data milik pengguna; koreksi dilakukan lewat "minta perbaikan". Data penilaian dan operasional diubah Admin dengan alasan wajib | FR-105 |
| BR-16 | Banding diputus oleh Admin yang bukan pembuat keputusan awal | FR-074 |
| BR-17 | Hibah tidak boleh dicocokkan dengan organisasi tempat Donatur yang sama menjadi CP (status keanggotaan apa pun selain NONAKTIF) | §8.5 E4 |
| BR-18 | Donatur ditandai untuk tinjauan bias bila menolak **2 matching berturut-turut** [Default RD-18]; penolakan karena alasan ongkir/pengiriman tidak dihitung | FR-039 |
| BR-19 | Organisasi hanya dapat TERVERIFIKASI bila CP Utamanya TERVERIFIKASI (sehingga selalu ada ≥ 1 CP terverifikasi) | T-ORG-03 |
| BR-20 | CP Operasional hanya dapat melakukan tindakan yang izinnya diberikan eksplisit oleh CP Utama; tidak ada izin bawaan selain melihat informasi organisasi. Ubah data organisasi dan kelola keanggotaan CP hanya CP Utama | FR-118, §6.2 |
| BR-21 | Pada Metode 1, ASA KITA tidak memesan, membayar, atau bertanggung jawab atas kurir; Donatur mencatat rincian pengiriman | FR-091 |
| BR-22 | Pada Metode 2, organisasi membayar ongkir langsung ke penyedia jasa kirim di luar sistem; bila penyedia tidak mendukung pembayaran oleh penerima, kurir dipesan oleh organisasi dengan pendampingan Admin | FR-124 |
| BR-23 | Matching tidak dapat dibuat sebelum semua butir wajib daftar periksa CK-DON, CK-ORG, CK-ITM, CK-REQ, dan CK-MAT berstatus "lolos"; pengiriman tidak dapat dikirim sebelum CK-SHP lolos | FR-120 |
| BR-24 | Layar dan API yang diakses organisasi tidak boleh memuat identitas Donatur anonim (nama asli, No. WA, email, alamat, foto, ID akun) | FR-136, NFR-027 |
| BR-25 | Skor dan peringkat kandidat dihitung dengan rumus, nilai, pembulatan, dan urutan pemecah seri yang terdokumentasi di §8; input dan versi konfigurasi yang sama selalu menghasilkan hasil yang sama | §8, FR-121 |
| BR-26 | Dokumen verifikasi sensitif hanya dapat dilihat pemiliknya dan Admin dengan izin `AKSES_DOKUMEN`, melalui akses sementara yang tercatat | FR-026 |
| BR-27 | Audit log tidak boleh memuat isi dokumen identitas, rahasia (sandi, OTP, token), atau data pribadi langsung; aktor dan subjek dicatat dengan ID pseudonim | FR-130 |
| BR-28 | Data dihapus sesuai kebijakan retensi kecuali berada di bawah legal hold aktif | FR-128, FR-129 |
| BR-29 | Akun Admin terpisah dari akun Donatur/CP; Admin tidak boleh memverifikasi, mencocokkan, atau memutus banding atas objek yang terkait dengan dirinya | FR-131 |
| BR-30 | Selama pengajuan atau hibah DALAM_PROSES, field inti (item, jumlah, lokasi) terkunci; perubahan yang tetap terjadi pada pihak terkait (penangguhan, perubahan alamat organisasi yang disetujui, kedaluwarsa makanan) membatalkan matching yang belum disetujui Donatur | FR-122 |


---

### 3.3 Penegakan aturan di implementasi [v0.3]

| Aturan | Cara ditegakkan |
|---|---|
| BR-12, BR-13 (ongkir harus disetujui sebelum kirim; selisih berapa pun butuh persetujuan ulang) | Trigger basis data I-3 `shipments_fee_guard` dan layanan pengiriman; diuji otomatis (AC-SHP-01) |
| BR-21 / Metode 1 tanpa ongkir bagi organisasi | Pernyataan Donatur disimpan (`fee_declaration_at`); bila ongkir > 0 wajib rincian biaya + persetujuan CP (PD-01) |
| BR-07 (kuota 2 pengajuan aktif) | **[v0.3]** Pengecualian darurat dipakai **otomatis** saat CP membuat pengajuan berikutnya bila ada banding "Kebutuhan mendesak" yang diterima dan belum terpakai; satu banding = satu pengajuan tambahan (FR-014) |
| FR-111 / alokasi ganda | Kunci baris dalam transaksi + indeks unik parsial; diuji dengan dua permintaan paralel (AC-MAT-03) |
| BR-20 (izin CP) | Hak eksklusif CP Utama tidak dapat didelegasikan; izin yang dapat diberikan hanya `KELOLA_PENGAJUAN`, `KELOLA_PENERIMAAN`, `SETUJUI_ONGKIR` |
| BR-24 (anonimitas Donatur) | Tampilan pengiriman untuk CP (`CpShipmentView`) tidak pernah memuat identitas, kontak, alamat, atau ID Donatur; diuji otomatis (AC-PRIV-01) |
| BR-10, BR-27 (audit) | Audit log append-only berantai hash dengan ID pseudonim; catatan bebas disimpan terpisah di riwayat perubahan yang dapat diredaksi (AC-AUD-01) |

---

## 4. Kebutuhan Fungsional

Kolom **Dasar** menyebut sumber dan keputusan. Batas waktu TO-xx didefinisikan di §7.4; butir periksa CK-xxx di §10.4; transisi T-xxx di §7.2. ID yang digabung atau dialiaskan tercantum di §15.

### 4.1 M01 Identitas & Akses

| ID | Kebutuhan | Aktor | Prio | Dasar | Kriteria penerimaan |
|---|---|---|---|---|---|
| FR-002 | Sistem harus memungkinkan pendaftaran akun dengan nama, No. WhatsApp, kecamatan, kata sandi, pernyataan usia ≥ 18 tahun, consent PDP, dan email opsional | Publik | Must | S2; F 2A; P1-16; P2-01 | Diberikan No. WA yang sudah terdaftar, ketika mendaftar, maka ditolak dengan pesan "nomor sudah terdaftar". Tanpa consent atau pernyataan usia, pendaftaran ditolak. Email kosong diterima |
| FR-061 | Sistem harus memverifikasi No. WA dengan OTP 4 digit (berlaku TO-10), kirim ulang setelah 45 detik, maksimal 5 percobaan salah. **[v0.3]** Panjang OTP dapat dikonfigurasi terpisah untuk pengguna dan Admin; nilai berlaku 4 digit untuk semua (PD-06) | Publik, semua | Must | F 2A-1; P1-16 | Percobaan ke-6 ditolak dan nomor dikunci 15 menit; OTP kedaluwarsa ditolak; nilai OTP tidak tersimpan dalam bentuk asli di log maupun basis data |
| FR-003 | Sistem harus mengautentikasi dengan **No. WA + kata sandi** [Default RD-15]; email tidak dipakai sebagai identitas login. **[v0.3]** Opsi login lain di Figma (email/Google) tidak diimplementasikan; desain klien diselaraskan (PD-13) | Semua | Must | F 2B; T02 M-14 | Login dengan email ditolak; login sukses mengembalikan peran yang dimiliki akun |
| FR-137 | Sistem harus mengunci login sementara setelah 5 kegagalan berturut-turut selama 15 menit | Sistem | Must | NFR-028 | Percobaan ke-6 dalam masa kunci ditolak walau sandi benar; event LOGIN_LOCKED tercatat |
| FR-004 | Sistem harus menyediakan reset sandi via OTP dan logout | Semua | Must | F 2B-1 | Setelah reset, semua sesi lama tidak berlaku (permintaan dengan token lama ditolak) |
| FR-132 | Satu akun dapat memiliki peran Donatur dan/atau CP; pengguna memilih peran aktif di klien; akun Admin tidak dapat memiliki peran lain | Donatur, CP | Must | P2-02; T02 M-09; BR-29 | Akun dengan dua peran dapat beralih peran tanpa login ulang; permintaan API dievaluasi terhadap peran aktif; upaya menambah peran Donatur/CP pada akun Admin ditolak |
| FR-011 / FR-131 | Sistem harus mengelola akun Admin dan izin khusus Admin (§6.3). Admin pertama dibuat melalui prosedur bootstrap di luar aplikasi; Admin berikutnya dan pemberian izin khusus memerlukan persetujuan dua Admin yang memiliki izin `KELOLA_ADMIN` [Default RD-14] | Admin | Must | P1-15; T02 M-11; A5 | Pembuatan Admin oleh satu Admin saja tetap MENUNGGU_PERSETUJUAN; Admin tidak dapat menyetujui permintaannya sendiri; perubahan izin tercatat |

### 4.2 M02 Organisasi & Contact Person

| ID | Kebutuhan | Aktor | Prio | Dasar | Kriteria penerimaan |
|---|---|---|---|---|---|
| FR-080 | Sistem harus memungkinkan akun tanpa keanggotaan CP mendaftarkan organisasi: nama, kategori (daftar §9.5) [Default RD-16], alamat lengkap, kecamatan, titik lokasi, deskripsi kelompok yang dilayani | Akun terdaftar | Must | A1; P1-01 | Organisasi tersimpan DRAF; pendaftar menjadi CP Utama berstatus DRAF keanggotaan; akun yang sudah menjadi CP organisasi lain ditolak (FR-083) |
| FR-081 | Setiap organisasi memiliki tepat satu CP Utama dan 0..N CP Operasional; CP menyimpan nama, No. WA (dari akun), jabatan opsional | Sistem | Must | A1, A2 | Tidak ada keadaan tersimpan di mana organisasi memiliki 0 atau > 1 CP Utama |
| FR-082 | Akun, organisasi, dan keanggotaan CP disimpan sebagai entitas terpisah | Sistem | Must | P1-01 | Menonaktifkan akun CP tidak mengubah data organisasi |
| FR-083 | Satu akun hanya boleh memiliki satu keanggotaan CP berstatus selain NONAKTIF/DITOLAK | Sistem | Must | P1-01 | Undangan/registrasi kedua ditolak |
| FR-107 | CP Utama dapat mengundang CP Operasional dengan No. WA; penerima undangan mendaftar/masuk, mengunggah bukti CP, lalu diverifikasi Admin | CP Utama, Admin | Must | A1, A2 | Undangan kedaluwarsa 7 hari; CP Operasional tidak dapat bertindak sebelum TERVERIFIKASI |
| FR-118 | CP Utama dapat memberi dan mencabut izin `KELOLA_PENGAJUAN`, `KELOLA_PENERIMAAN`, `SETUJUI_ONGKIR` untuk setiap CP Operasional; tidak ada izin bawaan | CP Utama | Must | A2; BR-20 | CP Operasional baru tanpa izin hanya dapat melihat informasi organisasi; pencabutan berlaku pada permintaan berikutnya; setiap perubahan izin tercatat (CP_PERMISSION_CHANGED) |
| FR-119 | CP Utama dapat mengalihkan peran CP Utama ke CP Operasional yang TERVERIFIKASI; Admin dapat mengalihkan dengan alasan bila CP Utama NONAKTIF | CP Utama, Admin | Must | A2; T02 M-18 | Setelah pengalihan, CP Utama lama menjadi CP Operasional tanpa izin; tepat satu CP Utama tetap terjaga |
| FR-088 | CP Utama dapat mengubah data organisasi. Perubahan nama, kategori, atau alamat pada organisasi TERVERIFIKASI mengembalikan organisasi ke MENUNGGU_VERIFIKASI (T-ORG-07); **perubahan alamat ditolak** selama ada Pengiriman yang belum berstatus akhir | CP Utama | Must | A2; T02 M-07 | Ubah alamat saat ada pengiriman aktif → ditolak dengan pesan; perubahan lain → status MENUNGGU_VERIFIKASI, pengajuan yang sudah DALAM_PROSES tetap berjalan, pengajuan TERVERIFIKASI lain tidak menjadi kandidat sampai organisasi diverifikasi ulang |
| FR-108 | CP dapat keluar dan CP Utama/Admin dapat menonaktifkan CP Operasional; CP Utama tidak dapat keluar sebelum mengalihkan peran. Bila CP Utama adalah satu-satunya CP dan akunnya dihapus/dinonaktifkan, organisasi menjadi NONAKTIF (T-ORG-09) | CP, Admin | Must | P2-10; T02 M-18 | CP nonaktif kehilangan akses pada permintaan berikutnya; organisasi tanpa CP aktif tidak dapat membuat pengajuan |
| FR-089 | Sistem harus menampilkan kandidat duplikat organisasi kepada Admin bila: (a) kecamatan sama dan kemiripan nama ≥ 0,85 (normalisasi huruf kecil, tanpa tanda baca, tanpa kata umum "yayasan/panti/masjid/komunitas"); atau (b) alamat ternormalisasi sama; atau (c) No. WA salah satu CP sama | Sistem | Must | BR-02 | Uji dengan tiga pasangan contoh: tiap kondisi memunculkan kandidat; pasangan tanpa kondisi tidak muncul. Ukuran kemiripan ditetapkan di Technical Design dan diuji dengan contoh yang sama |
| FR-139 | Sistem harus mendukung status NONAKTIF untuk organisasi (permintaan CP Utama atau tanpa CP aktif) dan pengaktifan kembali oleh Admin | CP Utama, Admin | Should | T02 B-04 | Organisasi NONAKTIF tidak muncul di kandidat; pengaktifan kembali memerlukan verifikasi ulang |

### 4.3 M03 Verifikasi & Cross-check

| ID | Kebutuhan | Aktor | Prio | Dasar | Kriteria penerimaan |
|---|---|---|---|---|---|
| FR-025 | Antrean verifikasi terpisah untuk Donatur, organisasi, CP, pengajuan, hibah, dan banding, diurutkan dari yang paling lama menunggu, dengan penanda melewati SLA TO-07/TO-08 | Admin | Must | S2; F 5A-1; A4 | Item yang menunggu > 24 jam ditandai "melewati SLA" |
| FR-084 | Organisasi harus menyertakan ≥ 1 bukti: dokumen legal, surat keterangan RT/RW/kelurahan, surat rekomendasi mitra/tokoh, atau permintaan verifikasi lapangan | CP Utama | Must | P1-02; A1 | Pengiriman ke verifikasi tanpa salah satunya ditolak |
| FR-085 | CP harus mengunggah foto KTP dan surat penunjukan/keterangan dari organisasi; NIK tidak disimpan sebagai field | CP | Must | P1-02 | Tidak ada field NIK di data CP; tanpa kedua berkas pengiriman ditolak |
| FR-005 | Admin memutuskan TERVERIFIKASI / PERLU_REVISI / DITOLAK untuk setiap subjek; PERLU_REVISI dan DITOLAK wajib alasan; TERVERIFIKASI wajib semua butir wajib daftar periksa lolos | Admin | Must | S2; P1-10; A4 | Keputusan tanpa alasan atau dengan butir wajib "gagal/kosong" ditolak sistem |
| FR-100 | Admin memverifikasi Donatur dengan CK-DON; KTP diminta hanya bila salah satu indikator CK-DON-05 terpenuhi | Admin | Must | P1-03; A4 | Permintaan KTP tanpa indikator yang dipilih ditolak sistem |
| FR-104 / FR-120 | Sistem harus menyediakan daftar periksa CK-DON, CK-ORG, CK-CP, CK-ITM, CK-REQ, CK-MAT, CK-SHP (§10.4); setiap butir menyimpan hasil (lolos/gagal/tidak berlaku), pemeriksa, waktu, dan catatan | Admin | Must | A4; BR-23 | Matching tidak dapat dibuat bila butir wajib CK-DON/CK-ORG/CK-ITM/CK-REQ/CK-MAT tidak lolos; pengiriman tidak dapat DIKIRIM bila CK-SHP wajib tidak lolos |
| FR-086 | Pengajuan hanya dapat dibuat bila organisasi TERVERIFIKASI dan CP pembuat TERVERIFIKASI dengan izin `KELOLA_PENGAJUAN` atau CP Utama | Sistem | Must | BR-01; A2 | Permintaan lain ditolak (HTTP 403 / pesan jelas) |
| FR-026 | Berkas sensitif hanya dapat dilihat pemiliknya dan Admin berizin `AKSES_DOKUMEN`, melalui URL bertanda tangan 5 menit (TO-12), tanpa unduhan, dengan tujuan akses wajib untuk Admin | Pemilik, Admin | Must | A8; BR-26 | URL kedaluwarsa → 403; Admin tanpa izin → 403; setiap akses menghasilkan FILE_ACCESSED |
| FR-072 | Pratinjau berkas untuk Admin diberi watermark ID pseudonim pengakses dan waktu | Sistem | Must | F 5A-1 | Watermark tampil pada setiap halaman pratinjau |
| FR-027 | Admin memeriksa pengajuan (CK-REQ) dan hibah (CK-ITM) dan memutuskan TERVERIFIKASI / PERLU_REVISI / DITOLAK; pengajuan TERVERIFIKASI memicu perhitungan skor | Admin | Must | S2; A4 | Pengajuan TERVERIFIKASI selalu memiliki snapshot skor pertama |
| FR-028 | Admin mencatat verifikasi lapangan (pelaksana, tanggal, hasil, catatan) sebagai bukti organisasi | Admin | Should | D4 | Catatan lapangan dapat dipilih sebagai bukti di CK-ORG-02 |
| FR-101 | Admin melihat riwayat Donatur: hibah, keputusan matching, pengiriman, tanda, verifikasi | Admin | Must | A4 | Hanya Admin; endpoint untuk peran lain menolak |
| FR-102 | Admin melihat riwayat organisasi: pengajuan, verifikasi, bantuan diterima, konfirmasi, penawaran ongkir disetujui/ditolak, CP dan izinnya | Admin | Must | A4 | Seluruh butir tersebut tampil dalam satu tampilan riwayat untuk organisasi uji |
| FR-105 | Perubahan oleh Admin mengikuti tiga kelas data (§9.2): data milik pengguna tidak dapat diubah Admin [Default RD-17 butir f]; data penilaian dan operasional diubah dengan alasan wajib dan riwayat perubahan | Admin | Must | P1-04; BR-15 | Permintaan Admin mengubah field kelas 1 → ditolak; kelas 2/3 tanpa alasan → ditolak |
| FR-106 | Admin dapat menandai akun, organisasi, atau hibah sebagai "dicurigai" dengan alasan; objek bertanda dikecualikan dari kandidat dan matching DICOCOKKAN yang melibatkannya dibatalkan otomatis (T-MAT-06) | Admin | Must | A4 | Objek bertanda tidak muncul di kandidat; pencabutan tanda beralasan |
| FR-133 | Admin dapat menangguhkan Donatur atau organisasi dengan alasan. Efek: dikecualikan dari kandidat; matching DICOCOKKAN dibatalkan; pengiriman yang belum DIKIRIM ditandai "ditahan" (penanda FR-106, bukan status): transisi T-SHP-06 dan T-SHP-10 ditolak sampai Admin memutuskan lanjut (penanda dicabut) atau membatalkan (T-SHP-11); pengiriman DIKIRIM tetap berjalan | Admin | Must | T02 B-04 | Uji tiap efek pada data uji dengan transaksi di setiap status |

### 4.4 M04 Pengajuan

| ID | Kebutuhan | Aktor | Prio | Dasar | Kriteria penerimaan |
|---|---|---|---|---|---|
| FR-087 | CP berizin membuat pengajuan atas nama organisasi: **satu** item katalog [Default RD-17 butir b], jumlah diminta (bilangan bulat ≥ 1, satuan katalog), jumlah penerima manfaat, jumlah penerima manfaat rentan (§8.3), ringkasan alasan (20–500 karakter), urgensi (Mendesak/Minggu ini/Reguler), dokumen pendukung opsional (≤ 3 berkas), pernyataan kejujuran | CP Utama, CP `KELOLA_PENGAJUAN` | Must | S2; F 3P-3; P1-13; A2 | Field di luar batas ditolak; jumlah rentan > jumlah penerima manfaat ditolak; tersimpan DIAJUKAN |
| FR-013 | Organisasi dibatasi 2 pengajuan aktif (DIAJUKAN, PERLU_REVISI, TERVERIFIKASI, DALAM_PROSES) [Default RD-07] | Sistem | Must | BR-07 | Pengajuan ke-3 ditolak; setelah salah satu menjadi TERPENUHI/DIBATALKAN/DITOLAK, pengajuan baru diterima |
| FR-014 | Pengecualian kuota darurat lewat banding jenis "Kebutuhan mendesak" yang diterima Admin; pengecualian berlaku untuk satu pengajuan | CP Utama, Admin | Should | BR-07; F 3P-9 | Setelah banding diterima, satu pengajuan tambahan dapat dibuat walau kuota penuh |
| FR-015 | Ringkasan alasan diperiksa terhadap daftar kata terlarang yang dapat dikonfigurasi [Default RD-17 butir g]; hasil cek tampil ke Admin sebagai CK-REQ-04 | Sistem | Should | BR-09 | Teks mengandung kata terlarang ditolak dengan pesan santun |
| FR-016 | CP melihat pratinjau kartu yang akan dilihat Donatur sebelum mengirim | CP | Should | F 3P-5; P1-05 | Isi pratinjau identik dengan respons kartu Donatur (FR-035) untuk data uji yang sama |
| FR-017 | CP melihat riwayat status pengajuan dalam 4 langkah tampilan (§7.5) dan skor S tampilan | CP | Must | F; P1-09 | Untuk setiap kombinasi status di tabel §7.5, langkah yang tampil sesuai tabel |
| FR-018 | CP berizin memperbaiki pengajuan PERLU_REVISI dan mengirim ulang pengajuan yang sama; revisi tidak menambah hitungan kuota [Default RD-17 butir a] | CP | Must | P1-10 | ID pengajuan tidak berubah; hitungan kuota tidak bertambah |
| FR-019 | CP berizin dapat membatalkan pengajuan berstatus DIAJUKAN, PERLU_REVISI, TERVERIFIKASI, atau DALAM_PROSES dengan matching DICOCOKKAN; tidak dapat setelah Donatur menyetujui matching | CP | Must | §7.2 T-REQ-07 | Pembatalan saat matching DISETUJUI_DONATUR ditolak |
| FR-123 | Pengajuan menyimpan jumlah terpenuhi. Setelah pengiriman SELESAI, bila sisa kebutuhan > 0 pengajuan kembali TERVERIFIKASI dengan sisa; bila 0 menjadi TERPENUHI [Default RD-06] | Sistem | Must | A6; T02 M-02 | Diminta 50, alokasi 20 SELESAI → TERVERIFIKASI sisa 30; alokasi 30 berikutnya SELESAI → TERPENUHI |
| FR-064 | Pernyataan kejujuran (pengajuan) dan jaminan kelayakan (hibah) disimpan dengan pelaku dan waktu | CP, Donatur | Must | F 3P-5, 4D-3 | Pengiriman tanpa centang ditolak |
| FR-079 | Draf disimpan di perangkat saat offline; pengiriman ulang dengan kunci idempotensi yang sama tidak membuat data ganda | CP, Donatur | Should | F 0E | Dua permintaan identik dengan kunci sama → satu data |

### 4.5 M05 Hibah

| ID | Kebutuhan | Aktor | Prio | Dasar | Kriteria penerimaan |
|---|---|---|---|---|---|
| FR-020 | Donatur mendaftarkan hibah barang: item katalog, kondisi, jumlah (≥ 1, satuan katalog), 1–5 foto, lokasi jemput (titik + kecamatan), jadwal kesiapan | Donatur | Must | S2; P2-08 | Tanpa foto atau lokasi ditolak |
| FR-021 | Donatur mendaftarkan hibah makanan: item katalog makanan, porsi, halal, tersegel, batas layak konsumsi, foto, lokasi jemput | Donatur | Must | S2; D5 | Batas layak < waktu sekarang + 2 jam ditolak; halal/tersegel tidak dicentang ditolak |
| FR-065 | Hibah menyimpan rentang jadwal kesiapan | Donatur | Should | F 4D-3 | Rentang dengan akhir sebelum awal ditolak |
| FR-090 | Donatur memilih preferensi Metode 1 atau Metode 2 saat mendaftarkan hibah | Donatur | Must | A3 | Hibah tanpa preferensi ditolak |
| FR-024 | Donatur melihat dan mengubah hibah DIAJUKAN/PERLU_REVISI/TERVERIFIKASI; field inti terkunci saat DALAM_PROSES (BR-30); dapat menarik hibah sebelum matching disetujui | Donatur | Must | BR-30 | Ubah jumlah saat DALAM_PROSES ditolak; tarik saat DICOCOKKAN membatalkan matching (T-MAT-06) |
| FR-127 | Sistem menandai hibah makanan KEDALUWARSA saat sisa waktu layak < 2 jam dan belum DIKIRIM; matching dan pengiriman terkait dibatalkan (T-ITM-08) | Sistem | Must | BR-03; T02 B-04 | Job berjalan setiap ≤ 5 menit; uji dengan hibah yang melewati batas |

### 4.6 M06 Skor

| ID | Kebutuhan | Aktor | Prio | Dasar | Kriteria penerimaan |
|---|---|---|---|---|---|
| FR-029 | Sistem menghitung S per pengajuan sesuai §8.3–8.4 | Sistem | Must | S1, S2; A6; BR-25 | Lulus seluruh kasus uji §8.7 |
| FR-109 | Skor dihitung ulang pada waktu evaluasi: saat daftar kandidat dibuat dan saat komponen dikalibrasi atau banding diputus; setiap perhitungan menghasilkan snapshot baru | Sistem | Must | P1-11; A6 | Dua evaluasi dengan input dan waktu evaluasi sama menghasilkan S identik |
| FR-110 | Admin dapat mengkalibrasi tingkat urgensi atau jumlah penerima manfaat rentan yang terverifikasi, dengan alasan wajib | Admin | Must | F 5A-5; BR-15 | Nilai lama/baru tercatat di riwayat perubahan; snapshot baru dibuat |
| FR-121 | Setiap snapshot menyimpan nilai input, nilai komponen, bobot, versi konfigurasi, waktu evaluasi, dan hasil; Admin dapat melihat penjelasan skor dan alasan setiap kandidat lolos/tidak lolos filter | Sistem, Admin | Must | A6 | Penjelasan menampilkan semua elemen tersebut untuk kandidat uji |
| FR-060 | Bobot, nilai urgensi, parameter L/P/K, radius, kuota, dan batas waktu dapat dikonfigurasi; setiap perubahan membuat versi baru dan berlaku untuk evaluasi berikutnya | Admin `KELOLA_KONFIGURASI` | Must | NFR-019 | Bobot yang jumlahnya ≠ 1,00 ditolak; snapshot lama tetap merujuk versi lamanya |

### 4.7 M07 Matching & Persetujuan Donatur

| ID | Kebutuhan | Aktor | Prio | Dasar | Kriteria penerimaan |
|---|---|---|---|---|---|
| FR-031 | Sistem menampilkan kandidat pengajuan untuk sebuah hibah (dan kandidat hibah untuk sebuah pengajuan) menurut filter E1–E8 dan urutan §8.5 | Sistem, Admin | Must | A6; P1-12 | Hasil identik dengan kasus uji §8.7 |
| FR-066 | Kandidat peringkat pertama ditandai "Rekomendasi"; Admin boleh memilih kandidat lain dengan alasan wajib | Sistem, Admin | Must | A6 | Memilih bukan peringkat 1 tanpa alasan ditolak; alasan tercatat |
| FR-032 | Antrean hibah untuk Admin mendahulukan makanan dengan sisa waktu layak terpendek, lalu barang berdasarkan waktu verifikasi terlama | Sistem | Must | S2; D4 | Urutan antrean uji sesuai aturan |
| FR-103 | Sebelum konfirmasi match, Admin mengisi CK-MAT; panel menampilkan data Donatur, organisasi, item, jumlah alokasi, jarak, preferensi metode, dan hasil CK sebelumnya | Admin | Must | A4 | Konfirmasi dengan butir wajib CK-MAT tidak lolos ditolak |
| FR-111 | Paling banyak satu matching aktif (DICOCOKKAN atau DISETUJUI_DONATUR) per hibah dan per pengajuan; jumlah alokasi = min(jumlah tersedia hibah, sisa kebutuhan pengajuan) | Sistem | Must | P1-12; A6 | Permintaan matching kedua untuk objek yang sama ditolak; alokasi dihitung sesuai rumus |
| FR-122 | Matching DICOCOKKAN dibatalkan otomatis (T-MAT-06) bila: hibah ditarik/kedaluwarsa, Donatur atau organisasi ditangguhkan/ditandai, organisasi kembali ke MENUNGGU_VERIFIKASI, atau pengajuan dibatalkan | Sistem | Must | BR-30; A6 | Uji tiap pemicu menghasilkan DIBATALKAN dan pihak terkait kembali TERVERIFIKASI |
| FR-034 | Donatur diberi tahu matching baru beserta batas waktu respons | Sistem | Must | S2 | Notifikasi memuat tenggat absolut |
| FR-035 | Donatur melihat kartu organisasi: kategori, kecamatan, item, jumlah alokasi, ringkasan alasan, skor S tampilan dari snapshot match; tanpa nama, alamat, CP, rincian komponen | Donatur | Must | BR-04; P1-05 | Respons API tidak memuat field tersembunyi (uji kontrak) |
| FR-036 | Donatur menyetujui matching dan mengonfirmasi atau mengubah metode kirim; sistem membuka data sesuai §9.3 dan membuat Pengiriman (T-SHP-01) | Donatur | Must | A3; P1-05 | Metode 1 → Donatur menerima nama organisasi, alamat kirim, nama & No. WA CP Utama; Metode 2 → tidak menerima data organisasi |
| FR-037 | Donatur menolak matching dengan alasan wajib dari daftar (Jarak, Barang tidak lagi tersedia, Ketidaksesuaian kebutuhan, Ongkir/pengiriman, Lainnya + teks) | Donatur | Must | P2-07 | Tanpa alasan ditolak; alasan "Ongkir/pengiriman" tidak dihitung untuk bias |
| FR-038 | Matching yang tidak direspons dalam TO-01/TO-02 menjadi KEDALUWARSA | Sistem | Must | BR-05 | Job memproses dalam ≤ 5 menit setelah tenggat |
| FR-033 | Setelah matching DITOLAK_DONATUR, KEDALUWARSA, atau DIBATALKAN, pengajuan dan hibah kembali TERVERIFIKASI dan muncul kembali di kandidat | Sistem | Must | S2 | Pasangan hibah–pengajuan yang ditolak Donatur tidak muncul lagi sebagai kandidat selama 30 hari (filter E8) [Default RD-17 butir j] |
| FR-039 | Donatur ditandai untuk tinjauan bias sesuai BR-18 | Sistem | Should | BR-18 | Dua penolakan berturut-turut non-ongkir → tanda muncul |
| FR-040 | Admin menindaklanjuti tanda bias (tutup tanpa tindakan, edukasi, tangguhkan) dengan alasan | Admin | Should | D4 | Setiap tindak lanjut tercatat |
| FR-041 | Donatur dapat mengaktifkan mode anonim di profil; pengaturan disalin ke matching saat Donatur menyetujui dan tidak berubah untuk matching itu | Donatur | Must | A5; BR-08 | Mengubah pengaturan setelah persetujuan tidak mengubah tampilan matching tersebut |
| FR-136 | Semua respons API yang dapat diakses CP disaring: bila Donatur anonim, tidak memuat nama asli, No. WA, email, alamat, foto, atau ID akun Donatur; label tampil "Donatur Anonim". Bila tidak anonim, hanya nama tampilan Donatur | Sistem | Must | A5; BR-24 | Uji kontrak otomatis pada semua endpoint CP dengan Donatur anonim tidak menemukan field identitas |
| FR-042 | Tidak ada peringkat atau profil publik Donatur | Sistem | Must | S2 | Tidak ada endpoint publik yang mengembalikan data per Donatur |

### 4.8 M08 Pengiriman & Ongkir

| ID | Kebutuhan | Aktor | Prio | Dasar | Kriteria penerimaan |
|---|---|---|---|---|---|
| FR-112 | Saat Donatur menyetujui matching, sistem membuat Pengiriman MENUNGGU_RINCIAN dengan metode terpilih | Sistem | Must | A7 | Setiap matching DISETUJUI_DONATUR memiliki tepat satu Pengiriman tidak-akhir |
| FR-091 | Metode 1: Donatur mengisi cara kirim (antar sendiri / kurir pihak ketiga), nama jasa, nomor resi (bila ada), perkiraan tiba. Bila kurir pihak ketiga dengan ongkir dibebankan ke organisasi, Donatur mengisi nilai ongkir → penawaran ongkir (T-SHP-02b); bila tidak ada ongkir → SIAP_DIKIRIM (T-SHP-02a) | Donatur | Must | A3; BR-21 | Kurir pihak ketiga tanpa pernyataan ada/tidaknya ongkir ditolak |
| FR-092 | Metode 2: Admin mencatat jasa kirim, perkiraan jadwal jemput, dan estimasi ongkir → penawaran ongkir (T-SHP-03) | Admin | Must | A3 | Estimasi wajib > 0 kecuali jasa "Relawan" (boleh 0 → SIAP_DIKIRIM) |
| FR-093 | Setiap penawaran ongkir dikirim ke CP Utama dan CP Operasional ber-izin `SETUJUI_ONGKIR` dengan rincian: barang, jumlah, metode, jasa, nilai, cara bayar, perkiraan waktu, tenggat TO-03/TO-04 | Sistem | Must | A3; P1-16 | Pesan WA + dalam aplikasi terkirim ke semua penerima yang berhak |
| FR-094 | CP berizin menyetujui atau menolak penawaran; keputusan pertama yang masuk berlaku; sistem mencatat CP, waktu, nilai | CP Utama, CP `SETUJUI_ONGKIR` | Must | A2, A3; BR-12 | Persetujuan kedua setelah keputusan pertama ditolak; CP tanpa izin → 403 |
| FR-113 | Penawaran tanpa keputusan dalam tenggat menjadi KEDALUWARSA dan diperlakukan sebagai penolakan | Sistem | Must | A7 | Job memproses ≤ 5 menit setelah tenggat |
| FR-098 | Setelah penawaran ditolak/kedaluwarsa, Pengiriman kembali MENUNGGU_RINCIAN; Donatur dan Admin diberi tahu dan dapat: mengajukan penawaran baru (jasa lain), mengganti metode (FR-125), atau membatalkan (FR-126) | Sistem, Donatur, Admin | Must | A3; BR-14 | Pengiriman tidak dapat maju ke SIAP_DIKIRIM dengan penawaran yang ditolak |
| FR-125 | Donatur dapat mengganti metode selama Pengiriman MENUNGGU_RINCIAN; penawaran aktif dibatalkan; pindah ke Metode 1 membuka data organisasi sesuai §9.3 dan tercatat DATA_DISCLOSED | Donatur | Must | A3, A5 | Data yang sudah dibuka tidak ditarik saat pindah ke Metode 2 (dicatat sebagai keterbatasan) |
| FR-124 | Metode 2: setelah penawaran DISETUJUI, Admin memesan kurir dan mencatat ID pesanan, nama/kontak kurir, nilai aktual, pemesan (ASA KITA atau organisasi) → KURIR_DIPESAN. Bila jasa tidak mendukung pembayaran oleh penerima, pemesan = organisasi dengan pendampingan Admin, dan CP berizin mencatat ID pesanan | Admin, CP | Must | A3; BR-22; P1-07 | KURIR_DIPESAN tanpa ID pesanan dan nilai aktual ditolak |
| FR-095 | Bila nilai aktual > nilai disetujui (selisih berapa pun) sebelum DIKIRIM, sistem membuat penawaran revisi dan Pengiriman menjadi MENUNGGU_PERSETUJUAN_ULANG; pemesanan kurir tidak boleh dilanjutkan sampai revisi disetujui | Admin, Donatur | Must | A3; BR-13 | Nilai aktual Rp1 di atas nilai disetujui → status MENUNGGU_PERSETUJUAN_ULANG |
| FR-134 | Bila setelah DIKIRIM organisasi diminta membayar lebih dari nilai disetujui, CP berizin mencatat nilai yang diminta/dibayar; sistem membuat laporan selisih untuk Admin. Organisasi tidak diwajibkan sistem membayar melebihi nilai disetujui | CP, Admin | Must | A3 | Laporan selisih muncul di antrean Admin; status pengiriman tidak berubah |
| FR-096 | Sistem mencatat pihak pembayar (selalu organisasi), cara bayar (bayar di tujuan / dibayar saat pemesanan oleh organisasi), dan status bayar yang diperbarui CP berizin; bukti bayar opsional [Default RD-17 butir h]; tidak ada transaksi uang | CP, Sistem | Must | BR-11 | Tidak ada field saldo/rekening/nomor kartu |
| FR-097 | Bukti kirim wajib: Metode 1 foto serah atau resi; Metode 2 foto serah ke kurir dan ID pesanan | Donatur, Admin | Must | BR-06 | Transisi ke DIKIRIM tanpa bukti ditolak |
| FR-043 | Status DIKIRIM ditetapkan Donatur (Metode 1, dari SIAP_DIKIRIM) atau Donatur/Admin (Metode 2, dari KURIR_DIPESAN) setelah CK-SHP lolos | Donatur, Admin | Must | A7 | Transisi dari status lain ditolak |
| FR-044 | CP diberi tahu saat DIKIRIM: jasa, kontak kurir (Metode 2 atau Metode 1 kurir pihak ketiga), resi, perkiraan tiba; identitas Donatur mengikuti FR-136 | Sistem | Must | A5 | Pesan untuk Donatur anonim tidak memuat identitas |
| FR-099 | Setiap tindakan Admin pada pengiriman tercatat; perubahan nilai/jadwal wajib alasan | Admin | Must | A3; BR-10 | Perubahan tanpa alasan ditolak |
| FR-126 | Pengiriman yang belum DIKIRIM dapat dibatalkan oleh Admin (alasan wajib) atau oleh Donatur (alasan wajib, sebelum KURIR_DIPESAN); efek sesuai T-SHP-11 | Admin, Donatur | Must | A7 | Pembatalan oleh Donatur saat KURIR_DIPESAN ditolak |
| FR-138 | Pengiriman MENUNGGU_RINCIAN melewati TO-05 dieskalasi ke Admin | Sistem | Should | A7 | Item muncul di antrean eskalasi |

### 4.9 M09 Penerimaan & Penyelesaian

| ID | Kebutuhan | Aktor | Prio | Dasar | Kriteria penerimaan |
|---|---|---|---|---|---|
| FR-045 | CP Utama atau CP `KELOLA_PENERIMAAN` mengonfirmasi penerimaan: 1–3 foto barang tanpa wajah, dua checklist (jumlah sesuai, layak), jumlah diterima, rating 1–5 opsional, doa opsional dengan izin tampil → DITERIMA | CP | Must | S2; F 3P-8; A2 | Tanpa foto atau checklist ditolak; jumlah diterima > alokasi ditolak |
| FR-046 | Admin memeriksa bukti kirim dan konfirmasi (CK-SHP-05) lalu menetapkan SELESAI; hanya Admin | Admin | Must | BR-06 | CP/Donatur tidak dapat menetapkan SELESAI |
| FR-048 | Pengunggah diberi pengingat "tanpa wajah"; Admin dapat menolak bukti yang melanggar dan meminta unggah ulang | Admin | Must | BR-09 | Bukti ditolak → pengunggah menerima permintaan unggah ulang |
| FR-049 | CP berizin dapat melaporkan kendala (tidak sampai, rusak, jumlah kurang) saat DIKIRIM; Admin menyelesaikan menjadi DITERIMA (dengan jumlah diterima) atau GAGAL (T-SHP-13) | CP, Admin | Must | GAP-20 | Laporan terbuka menahan pengingat konfirmasi |
| FR-135 | Bila tidak ada konfirmasi setelah TO-06, sistem mengingatkan CP lalu mengeskalasi ke Admin; Admin tidak dapat mengonfirmasi atas nama CP | Sistem | Must | BR-06 | Eskalasi muncul pada waktu yang ditentukan |
| FR-067 | Rating 1–5 opsional tersimpan | CP | Could | F 3P-8 | Nilai di luar 1–5 ditolak |

### 4.10 M10 Banding & Laporan

| ID | Kebutuhan | Aktor | Prio | Dasar | Kriteria penerimaan |
|---|---|---|---|---|---|
| FR-050 | Banding dapat diajukan atas penolakan akun Donatur, organisasi, CP, pengajuan, atau hibah, serta jenis "Kebutuhan mendesak" dan "Kendala penyaluran"; satu banding per keputusan [Default RD-17 butir d]; SLA TO-08 | CP berizin, Donatur | Must | S2; F 3P-9 | Banding kedua atas keputusan sama ditolak |
| FR-074 | Banding ditugaskan ke Admin yang bukan pemutus awal dan tidak terkait objek (BR-29); bila tidak ada Admin yang memenuhi syarat, banding ditandai "menunggu peninjau" dan SLA dijeda | Sistem | Must | BR-16 | Admin pemutus awal tidak dapat membuka banding untuk diputus |
| FR-051 | Pengguna dapat melaporkan penyalahgunaan; Admin menindaklanjuti (tutup, tandai FR-106, tangguhkan FR-133) | Semua, Admin | Should | S2 | Setiap laporan memiliki status TERBUKA/SELESAI dan tindak lanjut tercatat |

### 4.11 M11 Notifikasi

| ID | Kebutuhan | Aktor | Prio | Dasar | Kriteria penerimaan |
|---|---|---|---|---|---|
| FR-052 | Notifikasi status melalui Web Push dan dalam aplikasi untuk peristiwa di §10.1 | Sistem | Must | S2; P1-16 | Setiap peristiwa uji menghasilkan notifikasi ke penerima yang benar |
| FR-053 | Pesan WhatsApp untuk OTP, hasil verifikasi, penawaran ongkir, eskalasi konfirmasi, hapus akun; gagal kirim dicoba ulang 3 kali dengan jeda bertambah | Sistem | Must | P1-16 | Kegagalan akhir tercatat dan tampil di dasbor Admin |

### 4.12 M12 Berkas & Dokumen Sensitif

| ID | Kebutuhan | Aktor | Prio | Dasar | Kriteria penerimaan |
|---|---|---|---|---|---|
| FR-115 | Berkas disimpan terenkripsi; ≤ 5 MB; JPG/PNG/PDF; metadata EXIF lokasi dihapus dari foto | Sistem | Must | NFR-004; F | Berkas > 5 MB atau format lain ditolak; foto tersimpan tanpa EXIF GPS |
| FR-129 | Berkas dan data dihapus otomatis sesuai kebijakan retensi §9.4 [Default RD-10] kecuali di bawah legal hold | Sistem | Must | A8; BR-28 | Job harian; berkas yang melewati masa simpan tidak dapat diakses dan tercatat RETENTION_DELETED |
| FR-128 | Admin ber-izin `LEGAL_HOLD` dapat menempatkan dan mencabut legal hold pada subjek (akun, organisasi, transaksi) dengan alasan dan tanggal tinjau (≤ 90 hari) | Admin | Must | A8 | Data di bawah hold tidak terhapus oleh FR-129 maupun FR-068; hold melewati tanggal tinjau muncul di antrean Admin |

### 4.13 M13 Audit

| ID | Kebutuhan | Aktor | Prio | Dasar | Kriteria penerimaan |
|---|---|---|---|---|---|
| FR-054 | Semua tindakan Admin, transisi status, akses berkas, pembukaan data, perubahan izin, dan keputusan ongkir tercatat di audit log append-only (§10.2) | Sistem | Must | BR-10 | Tidak ada endpoint ubah/hapus audit; setiap event di §10.2 dihasilkan oleh skenario uji terkait |
| FR-130 | Audit log menyimpan ID pseudonim, kode aksi, tipe dan ID objek, waktu, kode alasan, dan referensi ke riwayat perubahan; nilai lama/baru dan teks alasan bebas disimpan di **riwayat perubahan** terpisah yang dapat diredaksi | Sistem | Must | A8; BR-27 | Pemindaian audit log uji tidak menemukan nama, No. WA, alamat, OTP, sandi, token, atau isi dokumen |
| FR-073 | Audit log berantai hash; pemeriksaan integritas berkala dan sesuai permintaan | Sistem, Admin | Must | F 5A-7 | Mengubah satu entri uji menyebabkan pemeriksaan gagal pada entri tersebut |

### 4.14 M14 Transparansi & Laporan

| ID | Kebutuhan | Aktor | Prio | Dasar | Kriteria penerimaan |
|---|---|---|---|---|---|
| FR-055 | Dasbor publik: jumlah pengiriman SELESAI, jumlah per kategori katalog, sebaran per kecamatan, rasio tepat sasaran, median waktu ke matching (§10.5) [Default RD-19]; sel dengan < 5 transaksi disembunyikan; nama organisasi hanya bila organisasi setuju. **[v0.3]** Di MVP nama organisasi **tidak** ditampilkan karena persetujuan organisasi belum dimodelkan (PD-12) | Publik | Should | S2; P2-09 | Kecamatan dengan 4 transaksi tampil "< 5" |
| FR-030 | KPI Admin: ukuran antrean per jenis, item melewati SLA, makanan mendekati batas, tanda bias, median waktu verifikasi | Admin | Should | D4; F 5A | Angka sesuai data uji |
| FR-078 | Tren mingguan makanan vs barang | Admin | Could | F 5A | — (Could) |
| FR-056 | Indikator S2 §3.5.3 dihitung dari data | Admin | Could | S2 | — (Could) |
| FR-077 | Pencarian global Admin berdasarkan ID pengajuan/hibah/organisasi | Admin | Could | F 5A | Pencarian ID tepat mengembalikan objek |

### 4.15 M15 Data Master & Konfigurasi

| ID | Kebutuhan | Aktor | Prio | Dasar | Kriteria penerimaan |
|---|---|---|---|---|---|
| FR-062 | Katalog item: nama, kategori, satuan, jenis (barang/makanan), aktif | Admin `KELOLA_KONFIGURASI` | Must | P1-13 | Item nonaktif tidak dapat dipilih di pengajuan/hibah baru |
| FR-063 | Referensi kecamatan wilayah uji coba [RD-20] | Sistem | Must | F 2A | Pilihan kecamatan hanya dari referensi |
| FR-116 | Lokasi perangkat dapat dikonversi menjadi kecamatan | Semua | Should | F 2A-Modal | Koordinat uji menghasilkan kecamatan yang benar |
| FR-117 | Alamat organisasi dan lokasi jemput hibah disimpan dengan koordinat; jarak dihitung dengan rumus haversine (§8.5) | Sistem | Must | P1-12; A6 | Jarak uji sesuai rumus dengan pembulatan 0,1 km |
| FR-059 | Pengelolaan Mitra Pendukung | Admin | Should | F 5A-8 | Tidak dapat dipilih sebagai organisasi penerima |
| FR-075 | Mitra Pendukung baru MENUNGGU_VERIFIKASI sampai diperiksa | Admin | Should | F 5A-8 | — status awal benar |
| FR-076 | Dokumen legal Mitra Pendukung disimpan terenkripsi mengikuti FR-026 | Admin | Should | F 5A-8 | Akses mengikuti BR-26 |
| FR-058 | Relawan sebagai data master tanpa akun | Admin | Should | P1-14 | Tidak ada login untuk relawan |
| FR-114 | Daftar Jasa Kirim (nama, jenis: relawan/kurir lokal/layanan daring, dukungan bayar di tujuan: ya/tidak) | Admin | Must | A3 | Jasa dengan "bayar di tujuan: tidak" memaksa pemesan = organisasi (FR-124) |

### 4.16 M16 Privasi Pengguna

| ID | Kebutuhan | Aktor | Prio | Dasar | Kriteria penerimaan |
|---|---|---|---|---|---|
| FR-009 | Consent PDP (versi, waktu) dicatat; pengguna dapat melihatnya. Teks consent menyebut bahwa pesan WhatsApp (OTP, ringkasan barang, nilai ongkir) dikirim melalui penyedia pihak ketiga | Semua | Must | S2; T02 m-09 | Consent versi baru meminta persetujuan ulang saat login; teks consent memuat pernyataan WhatsApp |
| FR-069 | Pengguna melihat riwayat akses berkas miliknya (waktu, peran "Admin", tujuan) tanpa identitas Admin | Semua | Should | F 3P-10 | Tidak ada nama/ID Admin di respons |
| FR-070 | Pengguna mengubah nama, kecamatan, No. WA (dengan OTP ke nomor baru) | Semua | Should | F 3P-10 | Perubahan No. WA tanpa OTP ditolak |
| FR-068 | Permintaan hapus akun diproses ≤ TO-09; ditolak bila ada transaksi tidak-akhir (pengajuan DALAM_PROSES, hibah DALAM_PROSES, pengiriman belum akhir) atau legal hold [Default RD-17 butir e]; CP Utama yang masih memiliki CP Operasional TERVERIFIKASI harus mengalihkan peran dulu; bila ia satu-satunya CP, organisasi menjadi NONAKTIF (T-ORG-09) | Semua | Must | P2-10; A8 | Penghapusan: data akun dan profil dihapus, berkas dihapus, peta pseudonim dihapus; audit log tetap utuh (§10.3) |
| FR-071 | Preferensi Donatur: mode anonim, notifikasi | Donatur | Must | F 4D-9; A5 | Tidak ada pengaturan "riwayat publik" karena tidak ada riwayat publik [Default RD-17 butir c] |
| FR-010 | Preferensi teks 125% tersimpan di server | Semua | Should | D6 | Preferensi terbawa ke perangkat lain |
| FR-008 | Pernyataan usia ≥ 18 tahun saat registrasi [Default RD-17 butir i] | Semua | Must | P2-01 | Lihat FR-002 |


---

### 4.17 Klarifikasi kebutuhan di v0.3

| FR | Klarifikasi |
|---|---|
| FR-014 | Pengecualian kuota dari banding "Kebutuhan mendesak" yang diterima dipakai otomatis pada pengajuan berikutnya dan dicatat pada pengajuan tersebut (`quota.exceptionAppealId`) |
| FR-049 | Laporan kendala hanya dapat dibuat CP Utama atau CP berizin `KELOLA_PENERIMAAN` saat pengiriman DIKIRIM, paling banyak satu laporan terbuka per pengiriman. Penyelesaian **GAGAL** menjalankan T-SHP-12 (matching dibatalkan, pengajuan dan hibah dilepas); penyelesaian **DITERIMA** menjalankan T-SHP-13 dengan bukti dari CP |
| FR-051 | Laporan penyalahgunaan dapat dibuat oleh akun mana pun; Admin menindaklanjuti dan menutupnya dengan hasil |
| FR-127 | Hibah makanan menjadi KEDALUWARSA bila sisa waktu layak < 2 jam dan belum DIKIRIM; diperiksa job setiap menit |
| FR-123 / PD-10 | Saat SELESAI, jumlah terpenuhi pengajuan bertambah sebesar jumlah **diterima**; jumlah tersalurkan hibah bertambah sebesar jumlah **dialokasikan**. Selisih tercatat pada konfirmasi penerimaan (jumlah tidak sesuai) dan dapat ditindaklanjuti sebagai laporan kendala |
| FR-024 / PD-07 | Perubahan field inti hibah berstatus TERVERIFIKASI mengembalikan hibah ke DIAJUKAN untuk verifikasi ulang |
| FR-060 / PD-08 | Versi konfigurasi skor dibuat oleh satu Admin dan diaktifkan oleh Admin lain |
| FR-066 | Memilih kandidat yang bukan peringkat 1 mewajibkan butir CK-MAT-05 dan alasan pemilihan; matching makanan mewajibkan CK-MAT-06 |

---

## 5. Use Case

Setiap use case berdiri sendiri (tidak lagi merujuk T01C §8). Kolom **Otorisasi** merujuk §6. Alur alternatif diberi kode A.

| ID | Nama | Aktor & otorisasi | Prakondisi | Alur utama | Alur alternatif / pengecualian | Pascakondisi | FR |
|---|---|---|---|---|---|---|---|
| UC-01 | Registrasi akun | Publik | No. WA belum terdaftar | 1 isi formulir; 2 setujui PDP & usia; 3 OTP; 4 akun AKTIF | A1 OTP salah 5× → kunci 15 menit; A2 nomor terdaftar → arahkan ke login | Akun AKTIF tanpa peran | FR-002, FR-061, FR-008, FR-009, FR-116 |
| UC-02 | Login, reset sandi, ganti peran | Pemilik akun | Akun AKTIF | 1 No. WA + sandi; 2 pilih peran aktif bila > 1 | A1 gagal 5× → TERKUNCI_SEMENTARA; A2 reset via OTP | Sesi aktif dengan peran terpilih | FR-003, FR-004, FR-132, FR-137 |
| UC-03 | Daftarkan organisasi | Akun tanpa keanggotaan CP | — | 1 isi data organisasi; 2 unggah bukti organisasi; 3 unggah KTP & surat penunjukan CP; 4 kirim | A1 kandidat duplikat → tetap terkirim, ditandai untuk Admin | Organisasi MENUNGGU_VERIFIKASI; keanggotaan CP Utama MENUNGGU_VERIFIKASI | FR-080–FR-085, FR-089 |
| UC-04 | Daftar sebagai Donatur | Akun AKTIF | — | 1 lengkapi profil Donatur; 2 kirim | — | Verifikasi Donatur MENUNGGU_VERIFIKASI | FR-002, FR-071 |
| UC-05 | Verifikasi Donatur | Admin | Donatur menunggu | 1 buka antrean; 2 isi CK-DON; 3 putuskan | A1 indikator CK-DON-05 → minta KTP (PERLU_REVISI); A2 butir wajib gagal → DITOLAK beralasan | TERVERIFIKASI / PERLU_REVISI / DITOLAK | FR-005, FR-100, FR-104/120, FR-101 |
| UC-06 | Verifikasi organisasi dan CP | Admin + `AKSES_DOKUMEN` untuk membuka berkas | Organisasi/CP menunggu | 1 buka berkas (tujuan wajib); 2 isi CK-CP lalu CK-ORG; 3 putuskan CP; 4 putuskan organisasi | A1 CP Utama ditolak → organisasi tidak dapat TERVERIFIKASI (BR-19), status PERLU_REVISI; A2 verifikasi lapangan | Organisasi dan CP berstatus akhir keputusan | FR-005, FR-025, FR-026, FR-072, FR-028, FR-089, FR-102, FR-120 |
| UC-07 | Ajukan kebutuhan | CP Utama atau CP `KELOLA_PENGAJUAN` | Organisasi & CP TERVERIFIKASI; kuota tersedia | 1 isi pengajuan; 2 pratinjau; 3 pernyataan kejujuran; 4 kirim | A1 kuota penuh → tawarkan banding "Kebutuhan mendesak"; A2 offline → draf | Pengajuan DIAJUKAN | FR-086, FR-087, FR-013, FR-015, FR-016, FR-064, FR-079, FR-017 |
| UC-08 | Revisi atau batalkan pengajuan | CP Utama atau CP `KELOLA_PENGAJUAN` | Pengajuan PERLU_REVISI (revisi) atau status yang diizinkan FR-019 | 1 ubah; 2 kirim ulang | A1 batalkan → DIBATALKAN | DIAJUKAN / DIBATALKAN | FR-018, FR-019, FR-017 |
| UC-09 | Verifikasi pengajuan | Admin | Pengajuan DIAJUKAN | 1 isi CK-REQ; 2 kalibrasi bila perlu; 3 putuskan | A1 PERLU_REVISI; A2 DITOLAK | TERVERIFIKASI + snapshot skor | FR-027, FR-110, FR-029, FR-105, FR-109 |
| UC-10 | Daftarkan hibah | Donatur TERVERIFIKASI | — | 1 isi hibah; 2 foto; 3 lokasi jemput; 4 preferensi metode; 5 jaminan kelayakan | A1 makanan dengan sisa layak < 2 jam → ditolak | Hibah DIAJUKAN | FR-020, FR-021, FR-064, FR-065, FR-090, FR-024 |
| UC-11 | Verifikasi hibah | Admin | Hibah DIAJUKAN | 1 isi CK-ITM; 2 putuskan | A1 PERLU_REVISI / DITOLAK | Hibah TERVERIFIKASI | FR-027, FR-120 |
| UC-12 | Matching dan cross-check | Admin | Hibah & pengajuan TERVERIFIKASI | 1 buka hibah dari antrean; 2 lihat kandidat & penjelasan skor; 3 pilih (rekomendasi atau lain + alasan); 4 isi CK-MAT; 5 konfirmasi | A1 tidak ada kandidat → hibah tetap di antrean | Matching DICOCOKKAN; hibah & pengajuan DALAM_PROSES | FR-031, FR-032, FR-066, FR-103, FR-111, FR-121, FR-122 |
| UC-13 | Respons Donatur atas matching | Donatur pemilik hibah | Matching DICOCOKKAN | 1 lihat kartu; 2 setujui + metode | A1 tolak beralasan; A2 tenggat lewat → KEDALUWARSA | DISETUJUI_DONATUR + Pengiriman MENUNGGU_RINCIAN, atau objek kembali TERVERIFIKASI | FR-034–FR-038, FR-041, FR-112, FR-033, FR-039, FR-136 |
| UC-14 | Siapkan pengiriman Metode 1 | Donatur | Pengiriman MENUNGGU_RINCIAN, Metode 1 | 1 isi rincian; 2 bila ada ongkir → penawaran | A1 tanpa ongkir → SIAP_DIKIRIM; A2 ganti ke Metode 2; A3 batal | SIAP_DIKIRIM atau MENUNGGU_PERSETUJUAN_ONGKIR | FR-091, FR-125, FR-126, FR-127, FR-138 |
| UC-15 | Siapkan pengiriman Metode 2 | Admin | Pengiriman MENUNGGU_RINCIAN, Metode 2 | 1 pilih jasa kirim; 2 isi estimasi → penawaran | A1 relawan Rp0 → SIAP_DIKIRIM | MENUNGGU_PERSETUJUAN_ONGKIR | FR-092, FR-114, FR-138 |
| UC-16 | Setujui/tolak ongkir | CP Utama atau CP `SETUJUI_ONGKIR` | Penawaran DIAJUKAN | 1 lihat rincian; 2 setujui | A1 tolak beralasan; A2 tenggat lewat → KEDALUWARSA | SIAP_DIKIRIM atau kembali MENUNGGU_RINCIAN | FR-093, FR-094, FR-113, FR-098, FR-136 |
| UC-17 | Pesan kurir & persetujuan ulang | Admin (atau CP berizin untuk varian pemesanan oleh organisasi) | Pengiriman SIAP_DIKIRIM, Metode 2 | 1 pesan kurir; 2 catat ID pesanan & nilai aktual | A1 nilai aktual > disetujui → MENUNGGU_PERSETUJUAN_ULANG → CP setujui/tolak | KURIR_DIPESAN | FR-124, FR-095 |
| UC-18 | Kirim barang | Donatur (M1) / Donatur atau Admin (M2) | SIAP_DIKIRIM (M1) / KURIR_DIPESAN (M2); CK-SHP wajib lolos | 1 unggah bukti; 2 tandai DIKIRIM | A1 kurir gagal jemput → GAGAL atau ulang (T-SHP-12) | DIKIRIM; CP diberi tahu | FR-043, FR-044, FR-097 |
| UC-19 | Konfirmasi penerimaan | CP Utama atau CP `KELOLA_PENERIMAAN` | DIKIRIM | 1 foto; 2 checklist; 3 jumlah diterima; 4 rating/doa opsional | A1 laporan kendala; A2 tidak ada konfirmasi → pengingat & eskalasi | DITERIMA | FR-045, FR-049, FR-067, FR-135, FR-134, FR-096, FR-136 |
| UC-20 | Selesaikan penyaluran | Admin | DITERIMA | 1 periksa bukti (CK-SHP-05); 2 tetapkan SELESAI | A1 bukti melanggar → minta unggah ulang | SELESAI; matching TUNTAS; pemenuhan diperbarui | FR-046, FR-048, FR-123 |
| UC-21 | Banding & laporan penyalahgunaan | CP berizin / Donatur; Admin peninjau (BR-29) | Ada keputusan yang dapat dibanding | 1 ajukan; 2 Admin lain meninjau; 3 putus | A1 tidak ada peninjau → dijeda | DITERIMA / DITOLAK | FR-050, FR-074, FR-051, FR-014 |
| UC-22 | Kelola CP organisasi | CP Utama | Organisasi TERVERIFIKASI atau MENUNGGU_VERIFIKASI | 1 undang CP; 2 atur izin; 3 alihkan peran CP Utama; 4 nonaktifkan CP | A1 CP Utama NONAKTIF → Admin mengalihkan | Keanggotaan & izin diperbarui | FR-107, FR-108, FR-118, FR-119, FR-088, FR-139 |
| UC-23 | Privasi akun | Pemilik akun | — | 1 lihat consent & riwayat akses berkas; 2 ubah profil; 3 atur anonim; 4 hapus akun | A1 ada transaksi aktif / legal hold → hapus ditolak | Data diperbarui / dihapus | FR-009, FR-068–FR-071, FR-041, FR-010, FR-129 |
| UC-24 | Dasbor publik & KPI | Publik, Admin | — | Lihat agregat | — | — | FR-055, FR-030, FR-078, FR-056, FR-077, FR-042 |
| UC-25 | Tangguhkan, tandai, legal hold | Admin (+ `LEGAL_HOLD`) | — | 1 pilih subjek; 2 alasan; 3 terapkan | A1 cabut | Efek FR-106/FR-133/FR-128 | FR-106, FR-133, FR-128, FR-040, FR-129 |
| UC-26 | Kelola Admin, konfigurasi, data master | Admin `KELOLA_ADMIN` / `KELOLA_KONFIGURASI` | — | 1 ajukan perubahan; 2 Admin kedua menyetujui (untuk Admin/izin) | — | Versi konfigurasi baru / Admin baru | FR-011/131, FR-060, FR-062, FR-114, FR-059, FR-058, FR-063, FR-116, FR-117, FR-075, FR-076 |

---

## 6. Hak Akses (RBAC)

### 6.1 Peran

| Peran | Keterangan |
|---|---|
| Publik | Tidak login |
| Akun | Login, belum punya peran Donatur/CP |
| Donatur | Verifikasi Donatur TERVERIFIKASI untuk tindakan transaksi; sebelum itu hanya profil |
| CP Utama | Satu per organisasi; pemilik organisasi |
| CP Operasional | 0..N per organisasi; izin eksplisit (§6.2) |
| Admin | Akun khusus (BR-29); izin dasar + izin khusus (§6.3) |
| Sistem | Job terjadwal dan pemicu otomatis |

Aturan umum: (1) semua akses ditolak kecuali diizinkan tabel ini; (2) CP hanya bertindak untuk organisasinya sendiri; Donatur hanya untuk hibahnya sendiri; (3) CP berstatus selain TERVERIFIKASI hanya dapat melihat status keanggotaannya dan melengkapi berkasnya; (4) organisasi DITANGGUHKAN/NONAKTIF: CP hanya dapat melihat dan mengonfirmasi penerimaan pengiriman yang sudah DIKIRIM.

### 6.2 Matriks CP (keputusan A2)

✓ = diizinkan; P = hanya bila CP Operasional diberi izin tersebut; – = tidak diizinkan.

| Tindakan | CP Utama | CP Operasional | Izin |
|---|---|---|---|
| Melihat informasi organisasi, daftar CP, status pengajuan dan pengiriman | ✓ | ✓ | (dasar) |
| Membuat, merevisi, membatalkan pengajuan | ✓ | P | `KELOLA_PENGAJUAN` |
| Mengajukan banding atas pengajuan atau organisasi | ✓ | P (hanya atas pengajuan) | `KELOLA_PENGAJUAN` |
| Mengonfirmasi penerimaan, melaporkan kendala, mencatat status bayar ongkir dan selisih ongkir | ✓ | P | `KELOLA_PENERIMAAN` |
| Menyetujui / menolak penawaran ongkir dan revisinya | ✓ | P | `SETUJUI_ONGKIR` |
| Mencatat ID pesanan pada varian pemesanan oleh organisasi | ✓ | P | `SETUJUI_ONGKIR` |
| Mengubah data organisasi | ✓ | – | tidak dapat didelegasikan |
| Mengundang, menonaktifkan CP, mengatur izin | ✓ | – | tidak dapat didelegasikan |
| Mengalihkan peran CP Utama | ✓ | – | tidak dapat didelegasikan |
| Menonaktifkan organisasi | ✓ | – | tidak dapat didelegasikan |
| Melihat identitas Donatur | – (hanya sesuai §9.3) | – | — |
| Melihat kontak Donatur | – | – | — |

Catatan RD-09: izin `SETUJUI_ONGKIR` tidak diberikan bawaan kepada CP Operasional; CP Utama harus memberikannya secara eksplisit.

### 6.3 Izin Admin

Semua Admin memiliki **izin dasar**: antrean verifikasi, keputusan verifikasi, cross-check, matching, pengiriman Metode 2, penandaan, penangguhan, tindak lanjut laporan, banding (bila memenuhi BR-29), dasbor KPI, melihat audit log (pseudonim). Izin dasar **tidak** mencakup membuka berkas sensitif atau identitas Donatur anonim.

| Izin khusus | Memungkinkan | Pemberian |
|---|---|---|
| `AKSES_DOKUMEN` | Membuka berkas sensitif (KTP, surat penunjukan, dokumen organisasi) dengan tujuan wajib | Dua Admin `KELOLA_ADMIN` |
| `AKSES_IDENTITAS_DONATUR` | Melihat nama asli, No. WA, dan alamat Donatur pada antarmuka Admin (di luar penanganan langsung objek di antreannya, untuk investigasi) dengan alasan wajib | Dua Admin `KELOLA_ADMIN` |
| `LEGAL_HOLD` | Menempatkan / mencabut legal hold | Dua Admin `KELOLA_ADMIN` |
| `KELOLA_KONFIGURASI` | Bobot, parameter skor, radius, kuota, batas waktu, katalog, kecamatan, jasa kirim, daftar kata | Dua Admin `KELOLA_ADMIN` |
| `KELOLA_ADMIN` | Mengajukan & menyetujui pembuatan Admin dan pemberian izin | Bootstrap; selanjutnya dua Admin |
| `LIHAT_RIWAYAT_PERUBAHAN` | Melihat nilai lama/baru dan teks alasan di riwayat perubahan | Dua Admin `KELOLA_ADMIN` |

Catatan: Admin yang memproses verifikasi Donatur di antreannya melihat data Donatur yang diperlukan untuk CK-DON (nama, No. WA, kecamatan) sebagai izin dasar; `AKSES_IDENTITAS_DONATUR` diperlukan untuk akses di luar tugas antrean tersebut. Setiap akses identitas Donatur tercatat (DONOR_IDENTITY_ACCESSED).

### 6.4 Matriks tindakan utama

| Tindakan | Publik | Akun | Donatur | CP Utama | CP Op | Admin | Sistem |
|---|---|---|---|---|---|---|---|
| Registrasi / login | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ (login) | – |
| Daftarkan organisasi | – | ✓ | ✓ (bila belum CP) | – | – | – | – |
| Daftarkan / ubah / tarik hibah | – | – | ✓ (milik sendiri) | – | – | – | – |
| Setujui / tolak matching | – | – | ✓ | – | – | – | – |
| Isi rincian Metode 1, tandai DIKIRIM M1 | – | – | ✓ | – | – | – | – |
| Ganti metode kirim | – | – | ✓ (MENUNGGU_RINCIAN) | – | – | – | – |
| Catat jasa & estimasi M2, pesan kurir | – | – | – | – | – | ✓ | – |
| Tandai DIKIRIM M2 | – | – | ✓ | – | – | ✓ | – |
| Batalkan pengiriman | – | – | ✓ (sebelum KURIR_DIPESAN) | – | – | ✓ | ✓ (kedaluwarsa) |
| Tetapkan SELESAI | – | – | – | – | – | ✓ | – |
| Verifikasi, cross-check, matching | – | – | – | – | – | ✓ | – |
| Kalibrasi skor | – | – | – | – | – | ✓ | – |
| Hitung skor, kedaluwarsa, retensi | – | – | – | – | – | – | ✓ |
| Dasbor publik | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | – |
| Lihat riwayat akses berkas sendiri | – | ✓ | ✓ | ✓ | ✓ | – | – |
| Hapus akun sendiri | – | ✓ | ✓ | ✓ (setelah alih peran) | ✓ | – (via KELOLA_ADMIN) | – |

Tindakan CP pada pengajuan, ongkir, dan penerimaan mengikuti §6.2.

### 6.5 Konflik kepentingan (BR-29)

Admin tidak boleh memverifikasi, mencocokkan, memutus banding, atau menyetujui perubahan Admin yang menyangkut: akunnya sendiri; organisasi tempat No. WA-nya tercatat sebagai CP; Donatur dengan No. WA yang sama dengan No. WA pribadinya yang terdaftar; atau keputusan yang ia buat sendiri (untuk banding). Admin wajib mendeklarasikan keterkaitan lain; sistem menolak tindakan bila keterkaitan terdeteksi.


---

### 6.6 Penegakan di implementasi [v0.3]

- Izin CP dan Admin dievaluasi pada **setiap** permintaan (NFR-030). Semua endpoint membutuhkan sesi kecuali yang dinyatakan publik.
- Admin wajib **step-up OTP** setelah login; tindakan berisiko tinggi (mis. akses identitas Donatur, pemberian izin) mensyaratkan step-up ≤ 15 menit; sesi Admin berakhir setelah 30 menit tidak aktif (PD-02).
- Pemberian izin Admin dan aktivasi konfigurasi skor memakai prinsip **empat mata** (dua Admin berbeda). Dengan tepat dua Admin, permintaan dapat buntu bila Admin kedua adalah subjeknya; karena itu production mensyaratkan **minimal tiga Admin aktif** (PD-03).
- Bootstrap dua Admin pertama hanya melalui perintah CLI di server; tidak ada endpoint HTTP untuk bootstrap dan tidak ada akun/sandi bawaan.

---

## 7. Siklus Status

### 7.1 Daftar status

Status akhir ditandai **(akhir)**. Status DITOLAK pada verifikasi (Donatur, organisasi, CP, pengajuan, hibah) bersifat akhir **kecuali** banding yang DITERIMA (T-DON-06, T-ORG-06, T-CP-08, T-REQ-09, T-ITM-11); banding hanya dapat diajukan dalam 30 hari setelah keputusan. Tidak ada status tanpa transisi masuk maupun keluar kecuali status awal dan akhir.

| Objek | Status |
|---|---|
| Akun | MENUNGGU_OTP → AKTIF, TERKUNCI_SEMENTARA, NONAKTIF, DALAM_PENGHAPUSAN, DIHAPUS (akhir) |
| Verifikasi Donatur | MENUNGGU_VERIFIKASI, PERLU_REVISI, TERVERIFIKASI, DITOLAK, DITANGGUHKAN |
| Organisasi | DRAF, MENUNGGU_VERIFIKASI, PERLU_REVISI, TERVERIFIKASI, DITOLAK, DITANGGUHKAN, NONAKTIF |
| Keanggotaan CP | DIUNDANG, MENUNGGU_VERIFIKASI, PERLU_REVISI, TERVERIFIKASI, DITOLAK (akhir kecuali banding), NONAKTIF (akhir) |
| Pengajuan | DIAJUKAN, PERLU_REVISI, TERVERIFIKASI, DALAM_PROSES, TERPENUHI (akhir), DITOLAK (akhir kecuali banding), DIBATALKAN (akhir) |
| Hibah | DIAJUKAN, PERLU_REVISI, TERVERIFIKASI, DALAM_PROSES, TERSALURKAN (akhir), DITOLAK (akhir kecuali banding), DITARIK (akhir), KEDALUWARSA (akhir), TIDAK_TERSEDIA (akhir) |
| Matching | DICOCOKKAN, DISETUJUI_DONATUR, TUNTAS (akhir), DITOLAK_DONATUR (akhir), KEDALUWARSA (akhir), DIBATALKAN (akhir) |
| Pengiriman | MENUNGGU_RINCIAN, MENUNGGU_PERSETUJUAN_ONGKIR, SIAP_DIKIRIM, KURIR_DIPESAN, MENUNGGU_PERSETUJUAN_ULANG, DIKIRIM, DITERIMA, SELESAI (akhir), GAGAL (akhir), DIBATALKAN (akhir) |
| Penawaran Ongkir | DIAJUKAN, DISETUJUI, DITOLAK (akhir), KEDALUWARSA (akhir), DIGANTIKAN (akhir), DIBATALKAN (akhir) |
| Banding | DIAJUKAN, DITINJAU, DITERIMA (akhir), DITOLAK (akhir) |
| Laporan (kendala/penyalahgunaan/selisih ongkir) | TERBUKA, SELESAI (akhir) |
| Legal hold | AKTIF, DICABUT (akhir) |
| Permintaan Admin/izin | MENUNGGU_PERSETUJUAN, DISETUJUI (akhir), DITOLAK (akhir) |

### 7.2 Tabel transisi

Kolom: ID, dari → ke, aktor, prasyarat, efek sistem, event audit. Semua transisi yang tidak tercantum ditolak.

#### 7.2.1 Akun (T-ACC)

| ID | Dari → Ke | Aktor | Prasyarat | Efek | Audit |
|---|---|---|---|---|---|
| T-ACC-01 | (baru) → MENUNGGU_OTP | Publik | FR-002 valid | OTP dikirim | ACCOUNT_CREATED |
| T-ACC-02 | MENUNGGU_OTP → AKTIF | Publik | OTP benar dalam TO-10 | — | ACCOUNT_ACTIVATED |
| T-ACC-03 | AKTIF → TERKUNCI_SEMENTARA | Sistem | 5 gagal login | Buka otomatis setelah 15 menit (T-ACC-04) | LOGIN_LOCKED |
| T-ACC-04 | TERKUNCI_SEMENTARA → AKTIF | Sistem / pemilik | 15 menit lewat atau reset sandi | — | LOGIN_UNLOCKED |
| T-ACC-05 | AKTIF → NONAKTIF | Admin | Alasan | Sesi dicabut; efek FR-133 untuk peran | ACCOUNT_DEACTIVATED |
| T-ACC-06 | NONAKTIF → AKTIF | Admin | Alasan | — | ACCOUNT_REACTIVATED |
| T-ACC-07 | AKTIF/NONAKTIF → DALAM_PENGHAPUSAN | Pemilik | FR-068 syarat terpenuhi | Sesi dicabut | ACCOUNT_DELETION_REQUESTED |
| T-ACC-08 | DALAM_PENGHAPUSAN → DIHAPUS | Sistem | ≤ TO-09; tidak ada legal hold | Penghapusan §10.3; bila CP Utama tunggal → T-ORG-09 | ACCOUNT_DELETED |
| T-ACC-09 | DALAM_PENGHAPUSAN → AKTIF | Pemilik | Pembatalan sebelum diproses | — | ACCOUNT_DELETION_CANCELLED |

MENUNGGU_OTP yang tidak diselesaikan dalam 24 jam dihapus tanpa jejak selain metrik (bukan akun).

#### 7.2.2 Verifikasi Donatur (T-DON)

| ID | Dari → Ke | Aktor | Prasyarat | Efek | Audit |
|---|---|---|---|---|---|
| T-DON-01 | (baru) → MENUNGGU_VERIFIKASI | Akun | Profil lengkap | Masuk antrean | DONOR_SUBMITTED |
| T-DON-02 | MENUNGGU_VERIFIKASI → TERVERIFIKASI | Admin | CK-DON wajib lolos | — | DONOR_VERIFIED |
| T-DON-03 | MENUNGGU_VERIFIKASI → PERLU_REVISI | Admin | Alasan | Notifikasi | DONOR_REVISION_REQUESTED |
| T-DON-04 | PERLU_REVISI → MENUNGGU_VERIFIKASI | Donatur | Data diperbaiki | — | DONOR_RESUBMITTED |
| T-DON-05 | MENUNGGU_VERIFIKASI/PERLU_REVISI → DITOLAK | Admin | Alasan | Banding dimungkinkan | DONOR_REJECTED |
| T-DON-06 | DITOLAK → MENUNGGU_VERIFIKASI | Sistem | Banding DITERIMA | — | DONOR_APPEAL_ACCEPTED |
| T-DON-07 | TERVERIFIKASI → DITANGGUHKAN | Admin | Alasan | FR-133 | DONOR_SUSPENDED |
| T-DON-08 | DITANGGUHKAN → TERVERIFIKASI | Admin | Alasan | — | DONOR_REINSTATED |

#### 7.2.3 Organisasi (T-ORG)

| ID | Dari → Ke | Aktor | Prasyarat | Efek | Audit |
|---|---|---|---|---|---|
| T-ORG-01 | (baru) → DRAF | Akun | FR-080 | Pendaftar = CP Utama | ORG_CREATED |
| T-ORG-02 | DRAF/PERLU_REVISI → MENUNGGU_VERIFIKASI | CP Utama | Bukti FR-084 dan berkas CP Utama FR-085 lengkap | Masuk antrean | ORG_SUBMITTED |
| T-ORG-03 | MENUNGGU_VERIFIKASI → TERVERIFIKASI | Admin | CK-ORG wajib lolos; **CP Utama TERVERIFIKASI** (BR-19) | Pengajuan dapat dibuat | ORG_VERIFIED |
| T-ORG-04 | MENUNGGU_VERIFIKASI → PERLU_REVISI | Admin | Alasan | — | ORG_REVISION_REQUESTED |
| T-ORG-05 | MENUNGGU_VERIFIKASI/PERLU_REVISI → DITOLAK | Admin | Alasan | Banding dimungkinkan | ORG_REJECTED |
| T-ORG-06 | DITOLAK → MENUNGGU_VERIFIKASI | Sistem | Banding DITERIMA | — | ORG_APPEAL_ACCEPTED |
| T-ORG-07 | TERVERIFIKASI → MENUNGGU_VERIFIKASI | CP Utama | Perubahan nama/kategori/alamat (FR-088) | Pengajuan TERVERIFIKASI tidak menjadi kandidat; matching DICOCOKKAN dibatalkan (T-MAT-06); DALAM_PROSES berlanjut | ORG_REVERIFICATION_REQUIRED |
| T-ORG-08 | TERVERIFIKASI → DITANGGUHKAN | Admin | Alasan | FR-133 | ORG_SUSPENDED |
| T-ORG-08b | DITANGGUHKAN → TERVERIFIKASI | Admin | Alasan | — | ORG_REINSTATED |
| T-ORG-09 | DRAF/MENUNGGU_VERIFIKASI/PERLU_REVISI/TERVERIFIKASI/DITANGGUHKAN → NONAKTIF | CP Utama / Sistem | Permintaan CP Utama tanpa transaksi tidak-akhir, atau tidak ada CP aktif | Pengajuan tidak-akhir yang belum DALAM_PROSES → DIBATALKAN; matching DICOCOKKAN → DIBATALKAN; pengiriman tidak-akhir (hanya mungkin pada pemicu Sistem) dieskalasi ke Admin untuk T-SHP-11/12 atau penunjukan CP pengganti lewat T-ORG-10 | ORG_DEACTIVATED |
| T-ORG-10 | NONAKTIF → MENUNGGU_VERIFIKASI | Admin | Ada CP Utama aktif; alasan | — | ORG_REACTIVATION_REQUESTED |

Organisasi DITOLAK tanpa banding dalam 30 hari tetap DITOLAK; data mengikuti retensi §9.4.

#### 7.2.4 Keanggotaan CP (T-CP)

| ID | Dari → Ke | Aktor | Prasyarat | Efek | Audit |
|---|---|---|---|---|---|
| T-CP-01 | (baru) → DIUNDANG | CP Utama | No. WA | Undangan TO-11 | CP_INVITED |
| T-CP-02 | DIUNDANG → NONAKTIF | Sistem / CP Utama | Kedaluwarsa atau ditarik | — | CP_INVITE_EXPIRED |
| T-CP-03 | DIUNDANG/(pendaftar organisasi) → MENUNGGU_VERIFIKASI | Calon CP | Berkas FR-085 | — | CP_SUBMITTED |
| T-CP-04 | MENUNGGU_VERIFIKASI → TERVERIFIKASI | Admin | CK-CP wajib lolos | — | CP_VERIFIED |
| T-CP-05 | MENUNGGU_VERIFIKASI → PERLU_REVISI → MENUNGGU_VERIFIKASI | Admin / CP | Alasan / perbaikan | — | CP_REVISION_REQUESTED / CP_RESUBMITTED |
| T-CP-06 | MENUNGGU_VERIFIKASI/PERLU_REVISI → DITOLAK | Admin | Alasan | Bila CP Utama: organisasi tidak dapat diverifikasi sampai CP Utama diganti (FR-119) | CP_REJECTED |
| T-CP-08 | DITOLAK → MENUNGGU_VERIFIKASI | Sistem | Banding DITERIMA | — | CP_APPEAL_ACCEPTED |
| T-CP-07 | TERVERIFIKASI → NONAKTIF | CP sendiri / CP Utama / Admin / Sistem | CP Utama harus alih peran dulu, kecuali satu-satunya CP (→ T-ORG-09) | Izin dicabut | CP_DEACTIVATED |

Pengalihan peran CP Utama (FR-119) tidak mengubah status keanggotaan; dicatat CP_PRIMARY_TRANSFERRED.

#### 7.2.5 Pengajuan (T-REQ)

| ID | Dari → Ke | Aktor | Prasyarat | Efek | Audit |
|---|---|---|---|---|---|
| T-REQ-01 | (baru) → DIAJUKAN | CP berizin | FR-086, kuota | — | REQUEST_SUBMITTED |
| T-REQ-02 | DIAJUKAN → TERVERIFIKASI | Admin | CK-REQ wajib lolos | Snapshot skor | REQUEST_VERIFIED |
| T-REQ-03 | DIAJUKAN → PERLU_REVISI → DIAJUKAN | Admin / CP berizin | Alasan / perbaikan | Kuota tidak bertambah | REQUEST_REVISION_REQUESTED / REQUEST_RESUBMITTED |
| T-REQ-04 | DIAJUKAN/PERLU_REVISI → DITOLAK | Admin | Alasan | Banding dimungkinkan | REQUEST_REJECTED |
| T-REQ-05 | TERVERIFIKASI → DALAM_PROSES | Sistem | T-MAT-01 | — | REQUEST_MATCHED |
| T-REQ-06 | DALAM_PROSES → TERVERIFIKASI | Sistem | Matching DITOLAK_DONATUR/KEDALUWARSA/DIBATALKAN, atau Pengiriman GAGAL/DIBATALKAN, atau SELESAI dengan sisa > 0 | Kandidat kembali | REQUEST_RELEASED |
| T-REQ-07 | DIAJUKAN/PERLU_REVISI/TERVERIFIKASI → DIBATALKAN; DALAM_PROSES → DIBATALKAN hanya bila matching masih DICOCOKKAN | CP berizin / Sistem (T-ORG-09) | — | Matching DICOCOKKAN → DIBATALKAN | REQUEST_CANCELLED |
| T-REQ-08 | DALAM_PROSES → TERPENUHI | Sistem | Pengiriman SELESAI dan sisa = 0 | — | REQUEST_FULFILLED |
| T-REQ-09 | DITOLAK → DIAJUKAN | Sistem | Banding DITERIMA | — | REQUEST_APPEAL_ACCEPTED |

Pengajuan TERVERIFIKASI pada organisasi DITANGGUHKAN/MENUNGGU_VERIFIKASI tetap TERVERIFIKASI tetapi dikecualikan dari kandidat (filter E2).

#### 7.2.6 Hibah (T-ITM)

| ID | Dari → Ke | Aktor | Prasyarat | Efek | Audit |
|---|---|---|---|---|---|
| T-ITM-01 | (baru) → DIAJUKAN | Donatur TERVERIFIKASI | FR-020/021 | — | ITEM_SUBMITTED |
| T-ITM-02 | DIAJUKAN → TERVERIFIKASI | Admin | CK-ITM wajib lolos | Masuk antrean matching | ITEM_VERIFIED |
| T-ITM-03 | DIAJUKAN → PERLU_REVISI → DIAJUKAN | Admin / Donatur | Alasan / perbaikan | — | ITEM_REVISION_REQUESTED / ITEM_RESUBMITTED |
| T-ITM-04 | DIAJUKAN/PERLU_REVISI → DITOLAK | Admin | Alasan | Banding dimungkinkan | ITEM_REJECTED |
| T-ITM-05 | TERVERIFIKASI → DALAM_PROSES | Sistem | T-MAT-01 | Field inti terkunci | ITEM_MATCHED |
| T-ITM-06 | DALAM_PROSES → TERVERIFIKASI | Sistem | Matching berakhir tanpa penyaluran, Pengiriman GAGAL/DIBATALKAN dengan barang masih ada, atau SELESAI dengan sisa > 0 | — | ITEM_RELEASED |
| T-ITM-07 | DIAJUKAN/PERLU_REVISI/TERVERIFIKASI → DITARIK; DALAM_PROSES → DITARIK hanya bila matching DICOCOKKAN | Donatur | — | Matching DICOCOKKAN → DIBATALKAN | ITEM_WITHDRAWN |
| T-ITM-08 | DIAJUKAN/PERLU_REVISI/TERVERIFIKASI/DALAM_PROSES → KEDALUWARSA | Sistem | Makanan, sisa layak < 2 jam, Pengiriman belum DIKIRIM | Matching → DIBATALKAN; Pengiriman → DIBATALKAN (T-SHP-11); pengajuan → TERVERIFIKASI | ITEM_EXPIRED |
| T-ITM-09 | DALAM_PROSES → TERSALURKAN | Sistem | Pengiriman SELESAI, sisa hibah = 0 | — | ITEM_DISTRIBUTED |
| T-ITM-10 | DALAM_PROSES → TIDAK_TERSEDIA | Sistem / Admin | Pengiriman GAGAL karena barang hilang/rusak | — | ITEM_UNAVAILABLE |
| T-ITM-11 | DITOLAK → DIAJUKAN | Sistem | Banding DITERIMA | — | ITEM_APPEAL_ACCEPTED |

#### 7.2.7 Matching (T-MAT)

| ID | Dari → Ke | Aktor | Prasyarat | Efek | Audit |
|---|---|---|---|---|---|
| T-MAT-01 | (baru) → DICOCOKKAN | Admin | Filter E1–E8 lolos; CK-MAT wajib lolos; alasan bila bukan rekomendasi | Hibah & pengajuan → DALAM_PROSES; alokasi dihitung; snapshot | MATCH_CREATED |
| T-MAT-02 | DICOCOKKAN → DISETUJUI_DONATUR | Donatur | Dalam TO-01/TO-02 | Anonimitas disalin; Pengiriman T-SHP-01; data dibuka §9.3 | MATCH_APPROVED |
| T-MAT-03 | DICOCOKKAN → DITOLAK_DONATUR | Donatur | Alasan | T-REQ-06, T-ITM-06 | MATCH_REJECTED |
| T-MAT-04 | DICOCOKKAN → KEDALUWARSA | Sistem | Tenggat lewat | T-REQ-06, T-ITM-06 | MATCH_EXPIRED |
| T-MAT-05 | DISETUJUI_DONATUR → TUNTAS | Sistem | Pengiriman SELESAI | Pemenuhan diperbarui (FR-123) | MATCH_COMPLETED |
| T-MAT-06 | DICOCOKKAN → DIBATALKAN | Sistem / Admin | Pemicu FR-122 / Admin beralasan | T-REQ-06, T-ITM-06 (kecuali hibah KEDALUWARSA/DITARIK) | MATCH_CANCELLED |
| T-MAT-07 | DISETUJUI_DONATUR → DIBATALKAN | Sistem | Pengiriman GAGAL atau DIBATALKAN | Lihat T-SHP-11/12 | MATCH_CANCELLED |

#### 7.2.8 Pengiriman (T-SHP) dan Penawaran Ongkir (T-QUO)

| ID | Dari → Ke | Aktor | Prasyarat | Tindakan | Efek sistem | Audit |
|---|---|---|---|---|---|---|
| T-SHP-01 | (baru) → MENUNGGU_RINCIAN | Sistem | T-MAT-02 | Membuat Pengiriman dengan metode terpilih | Notifikasi Donatur (M1) atau Admin (M2); TO-05 berjalan | SHIPMENT_CREATED |
| T-SHP-02a | MENUNGGU_RINCIAN → SIAP_DIKIRIM | Donatur | Metode 1; antar sendiri, atau kurir pihak ketiga tanpa ongkir bagi organisasi | Isi rincian | CP diberi tahu perkiraan tiba | SHIPMENT_DETAILS_SET |
| T-SHP-02b | MENUNGGU_RINCIAN → MENUNGGU_PERSETUJUAN_ONGKIR | Donatur | Metode 1; kurir pihak ketiga dengan ongkir dibayar organisasi | Isi rincian + nilai | Penawaran T-QUO-01 | SHIPMENT_DETAILS_SET |
| T-SHP-03 | MENUNGGU_RINCIAN → MENUNGGU_PERSETUJUAN_ONGKIR | Admin | Metode 2; estimasi > 0 | Catat jasa & estimasi | Penawaran T-QUO-01 | SHIPMENT_DETAILS_SET |
| T-SHP-03b | MENUNGGU_RINCIAN → SIAP_DIKIRIM | Admin | Metode 2; jasa Relawan, Rp0 | Catat relawan & jadwal | — | SHIPMENT_DETAILS_SET |
| T-SHP-04 | MENUNGGU_PERSETUJUAN_ONGKIR → SIAP_DIKIRIM | CP berizin | Penawaran DIAJUKAN, dalam tenggat | Setujui | T-QUO-02 | SHIPPING_FEE_APPROVED |
| T-SHP-05 | MENUNGGU_PERSETUJUAN_ONGKIR → MENUNGGU_RINCIAN | CP berizin / Sistem | Penolakan beralasan / tenggat lewat | Tolak | T-QUO-03/04; Donatur & Admin diberi pilihan FR-098 | SHIPPING_FEE_REJECTED / SHIPPING_FEE_EXPIRED |
| T-SHP-06 | SIAP_DIKIRIM → KURIR_DIPESAN | Admin (atau CP berizin pada varian organisasi) | Metode 2; penawaran DISETUJUI; nilai aktual ≤ nilai disetujui | Pesan kurir, catat ID & nilai aktual | CP & Donatur diberi tahu jadwal jemput | COURIER_BOOKED |
| T-SHP-07 | SIAP_DIKIRIM/KURIR_DIPESAN → MENUNGGU_PERSETUJUAN_ULANG | Admin / Donatur (M1) | Nilai aktual atau revisi > nilai disetujui, sebelum DIKIRIM | Catat nilai baru | Penawaran lama → DIGANTIKAN; penawaran revisi T-QUO-01; pemesanan tidak dilanjutkan / ditahan | SHIPPING_FEE_INCREASED |
| T-SHP-08 | MENUNGGU_PERSETUJUAN_ULANG → SIAP_DIKIRIM (M1, M2 belum pesan) / KURIR_DIPESAN (M2 sudah pesan) | CP berizin | Revisi dalam tenggat | Setujui revisi | T-QUO-02 | SHIPPING_FEE_REAPPROVED |
| T-SHP-09 | MENUNGGU_PERSETUJUAN_ULANG → MENUNGGU_RINCIAN | CP berizin / Sistem | Tolak / tenggat lewat | Tolak revisi | Pesanan kurir dibatalkan Admin (bila ada); **pengiriman tidak dilanjutkan dengan nilai revisi**; pilihan FR-098 | SHIPPING_FEE_REAPPROVAL_REJECTED |
| T-SHP-10 | SIAP_DIKIRIM (M1) / KURIR_DIPESAN (M2) → DIKIRIM | Donatur (M1); Donatur/Admin (M2) | Bukti FR-097; CK-SHP-01..04 lolos | Tandai dikirim | Notifikasi CP (FR-044); TO-06 mulai dari perkiraan tiba | SHIPMENT_DISPATCHED |
| T-SHP-11 | MENUNGGU_RINCIAN/MENUNGGU_PERSETUJUAN_ONGKIR/SIAP_DIKIRIM/KURIR_DIPESAN/MENUNGGU_PERSETUJUAN_ULANG → DIBATALKAN | Admin / Donatur (sebelum KURIR_DIPESAN) / Sistem (T-ITM-08, FR-133) | Alasan | Batalkan | Penawaran aktif → DIBATALKAN; pesanan kurir dibatalkan; Matching → DIBATALKAN (T-MAT-07); Pengajuan → TERVERIFIKASI; Hibah → KEDALUWARSA (pemicu T-ITM-08), DITARIK (Donatur membatalkan dengan alasan "barang tidak lagi tersedia"), atau TERVERIFIKASI (selain itu) | SHIPMENT_CANCELLED |
| T-SHP-12 | KURIR_DIPESAN/DIKIRIM → GAGAL | Admin | Kurir gagal jemput tanpa jadwal ulang, barang hilang/rusak, alamat tidak dapat dijangkau; alasan | Tandai gagal | Matching → DIBATALKAN; Pengajuan → TERVERIFIKASI; Hibah → TERVERIFIKASI (barang masih ada) atau TIDAK_TERSEDIA; ongkir yang terlanjur dibayar dicatat; tanggung jawab kehilangan RD-13 | SHIPMENT_FAILED |
| T-SHP-12b | KURIR_DIPESAN → SIAP_DIKIRIM | Admin | Kurir gagal jemput, akan dipesan ulang | Batalkan pesanan | Pemesanan ulang mengikuti T-SHP-06/07 | COURIER_BOOKING_CANCELLED |
| T-SHP-13 | DIKIRIM → DITERIMA | CP berizin / Admin (hanya penyelesaian laporan kendala FR-049 dengan bukti dari CP) | Bukti FR-045 | Konfirmasi | Jumlah diterima dicatat | SHIPMENT_RECEIVED |
| T-SHP-14 | DITERIMA → SELESAI | Admin | CK-SHP-05 lolos | Tetapkan selesai | T-MAT-05; pemenuhan FR-123 → T-REQ-08 atau T-REQ-06; T-ITM-09 atau T-ITM-06 (sisa) | SHIPMENT_COMPLETED |

Pengiriman DIKIRIM tidak dapat dibatalkan; hanya berakhir DITERIMA→SELESAI atau GAGAL.

| ID | Dari → Ke (Penawaran Ongkir) | Aktor | Keterangan | Audit |
|---|---|---|---|---|
| T-QUO-01 | (baru) → DIAJUKAN | Donatur (M1) / Admin (M2) | Nilai, jasa, cara bayar, tenggat TO-03/TO-04; paling banyak satu penawaran DIAJUKAN per Pengiriman | SHIPPING_QUOTE_CREATED |
| T-QUO-02 | DIAJUKAN → DISETUJUI | CP berizin | Keputusan pertama berlaku | SHIPPING_FEE_APPROVED |
| T-QUO-03 | DIAJUKAN → DITOLAK | CP berizin | Alasan wajib | SHIPPING_FEE_REJECTED |
| T-QUO-04 | DIAJUKAN → KEDALUWARSA | Sistem | Tenggat lewat | SHIPPING_FEE_EXPIRED |
| T-QUO-05 | DISETUJUI → DIGANTIKAN | Sistem | Revisi naik (T-SHP-07) | SHIPPING_QUOTE_SUPERSEDED |
| T-QUO-06 | DIAJUKAN/DISETUJUI → DIBATALKAN | Sistem | Ganti metode, pembatalan pengiriman | SHIPPING_QUOTE_CANCELLED |

Penurunan nilai aktual di bawah nilai disetujui tidak memerlukan persetujuan ulang; nilai aktual dicatat dan CP diberi tahu.

#### 7.2.9 Banding, laporan, legal hold

| ID | Transisi | Aktor | Keterangan |
|---|---|---|---|
| T-APL-01 | (baru) → DIAJUKAN | CP berizin / Donatur | Satu per keputusan |
| T-APL-02 | DIAJUKAN → DITINJAU | Admin memenuhi BR-29 | — |
| T-APL-03 | DITINJAU → DITERIMA / DITOLAK | Admin peninjau | Alasan wajib; DITERIMA memicu T-DON-06/T-ORG-06/T-CP-08/T-REQ-09/T-ITM-11 atau pengecualian kuota |
| T-RPT-01 | (baru) → TERBUKA → SELESAI | Pelapor / Admin | Tindak lanjut wajib dicatat |
| T-HLD-01 | (baru) → AKTIF → DICABUT | Admin `LEGAL_HOLD` | Alasan; tinjau ≤ 90 hari |
| T-ADM-01 | (baru) → MENUNGGU_PERSETUJUAN | Admin `KELOLA_ADMIN` | Permintaan pembuatan Admin atau pemberian/pencabutan izin khusus (pencabutan oleh satu Admin berlaku langsung) |
| T-ADM-02 | MENUNGGU_PERSETUJUAN → DISETUJUI / DITOLAK | Admin `KELOLA_ADMIN` lain | Pengaju tidak dapat menyetujui sendiri; permintaan tanpa keputusan 7 hari → DITOLAK otomatis |

### 7.3 Invarian lintas objek

| No | Invarian |
|---|---|
| I-1 | Pengajuan atau hibah DALAM_PROSES ⇔ tepat satu matching DICOCOKKAN atau DISETUJUI_DONATUR yang melibatkannya |
| I-2 | Matching DISETUJUI_DONATUR ⇔ tepat satu Pengiriman tidak-akhir |
| I-3 | Pengiriman SIAP_DIKIRIM, KURIR_DIPESAN, atau DIKIRIM dengan ongkir > 0 ⇒ penawaran terakhir DISETUJUI dengan nilai ≥ nilai aktual |
| I-4 | Pengiriman pada status akhir ⇒ matching TUNTAS (SELESAI) atau DIBATALKAN (GAGAL/DIBATALKAN) |
| I-5 | Organisasi TERVERIFIKASI ⇒ CP Utama TERVERIFIKASI |
| I-6 | Setiap organisasi selain NONAKTIF memiliki tepat satu CP Utama tidak-NONAKTIF |
| I-7 | Jumlah terpenuhi pengajuan ≤ jumlah diminta; jumlah tersalurkan hibah ≤ jumlah hibah |
| I-8 | Tidak ada status objek yang berubah tanpa event audit |

Pemeriksaan invarian dijalankan sebagai uji otomatis atas setiap transisi dan sebagai job harian yang melapor ke Admin.

### 7.4 Batas waktu (dapat dikonfigurasi) [Default RD-08]

| ID | Batas | Nilai bawaan | Akibat |
|---|---|---|---|
| TO-01 | Respons Donatur atas matching (barang) | 72 jam | T-MAT-04 |
| TO-02 | Respons Donatur atas matching (makanan) | min(2 jam, sisa layak − 2 jam) | T-MAT-04 |
| TO-03 | Keputusan penawaran ongkir (barang) | 24 jam | T-QUO-04 |
| TO-04 | Keputusan penawaran ongkir (makanan) | 1 jam, tidak melewati sisa layak − 2 jam | T-QUO-04 |
| TO-05 | Pengiriman MENUNGGU_RINCIAN | 48 jam (barang) / 1 jam (makanan) | Eskalasi ke Admin (FR-138), tanpa pembatalan otomatis |
| TO-06 | Konfirmasi penerimaan | Pengingat 24 jam setelah perkiraan tiba; eskalasi 72 jam | FR-135 |
| TO-07 | SLA verifikasi | 24 jam | Penanda di antrean |
| TO-08 | SLA banding | 24 jam | Penanda di antrean |
| TO-09 | Penghapusan akun | 3 × 24 jam | T-ACC-08 |
| TO-10 | Masa berlaku OTP | 5 menit | OTP ditolak |
| TO-11 | Masa berlaku undangan CP | 7 hari | T-CP-02 |
| TO-12 | Masa berlaku URL berkas | 5 menit | 403 |

Job batas waktu berjalan setiap ≤ 5 menit dan idempoten.

### 7.5 Pemetaan tampilan 4 langkah (Figma)

| Langkah tampilan | Status internal (pengajuan dan pengiriman terkait) |
|---|---|
| 1 Diajukan | Pengajuan DIAJUKAN, PERLU_REVISI (label "Perlu revisi") |
| 2 Verifikasi | Pengajuan TERVERIFIKASI; DALAM_PROSES dengan matching DICOCOKKAN; Pengiriman MENUNGGU_RINCIAN; MENUNGGU_PERSETUJUAN_ONGKIR atau MENUNGGU_PERSETUJUAN_ULANG (label "Perlu persetujuan ongkir") |
| 3 Dikirim | Pengiriman SIAP_DIKIRIM, KURIR_DIPESAN, DIKIRIM, DITERIMA (label "Menunggu pemeriksaan Admin") |
| 4 Selesai | Pengiriman SELESAI; Pengajuan TERPENUHI |
| (Label khusus) | DITOLAK, DIBATALKAN tampil sebagai label merah di luar 4 langkah; GAGAL tampil "Pengiriman gagal, menunggu donatur lain" dan langkah kembali ke 2 |

Untuk pengajuan dengan pemenuhan sebagian, langkah mengikuti pengiriman aktif terakhir dan menampilkan "x dari y terpenuhi".


---

### 7.6 Job batas waktu [v0.3]

| Job | Transisi | Jadwal |
|---|---|---|
| `match.expire` | T-MAT-04 (matching lewat TO-01/TO-02 → KEDALUWARSA; pengajuan & hibah dilepas) | setiap menit |
| `quote.expire` | T-QUO-04 + T-SHP-05/09 (penawaran lewat tenggat → KEDALUWARSA; pengiriman kembali MENUNGGU_RINCIAN) | setiap menit |
| `food.expire` | T-ITM-08 (makanan < 2 jam sebelum batas layak → KEDALUWARSA; matching aktif dibatalkan) | setiap menit |
| `invite.expire` | T-CP-02 (undangan CP lewat TO-11 → NONAKTIF) | setiap jam |
| `account.erase` | Penghapusan akun jatuh tempo (TO-09) | setiap 15 menit |
| `outbox.dispatch` | Pengiriman notifikasi dalam aplikasi + WhatsApp | setiap menit |
| `retention.run` | Retensi §9.4 | harian 02.00 WIB |
| `audit.verify` | Pemeriksaan integritas rantai audit (NFR-008) | harian 03.00 WIB |

Semua job idempoten dan aman bila berjalan paralel. Eskalasi TO-05 (FR-138), pengingat/eskalasi TO-06 (FR-135), dan tinjauan legal hold belum dijalankan oleh job (§17.1).

---

## 8. Spesifikasi Skor & Matching (keputusan A6)

### 8.1 Prinsip

1. Deterministik: input yang sama dan waktu evaluasi `t` yang sama menghasilkan nilai dan urutan yang sama.
2. Dapat dijelaskan: setiap kandidat menyimpan alasan lolos/tidak lolos filter dan nilai setiap komponen (FR-121).
3. Semua parameter berada di konfigurasi berversi (FR-060). Nilai bawaan di bawah ini adalah **[Default]** yang belum dikonfirmasi PM dan tercatat di register residual.
4. Rumus bobot berasal dari sumber (S1, S2): **S = 0,35·U + 0,25·K + 0,20·L + 0,20·P**. Definisi L sebagai "Lama menunggu" adalah keputusan P1-11. Nilai skala, normalisasi, dan pembulatan **tidak terdapat di sumber** dan ditetapkan sebagai default di 8.3.

### 8.2 Notasi

`t` = waktu evaluasi (UTC, presisi detik). Semua komponen bernilai bilangan bulat 0–100. Pembulatan "setengah ke atas" (half-up) dihitung dengan aritmetika desimal tepat, bukan floating point.

### 8.3 Komponen

| Komponen | Definisi | Rumus | Sumber nilai | Default |
|---|---|---|---|---|
| U Urgensi | Tingkat urgensi yang terverifikasi Admin | Mendesak = 100; Minggu ini = 70; Reguler = 40 | Field urgensi pengajuan; Admin dapat mengkalibrasi (FR-110) | RD-01 |
| K Kerentanan | Proporsi penerima manfaat rentan | K = round_half_up(100 × r / n), dibatasi 0–100; n = jumlah penerima manfaat (≥ 1), r = jumlah rentan terverifikasi | Diisi CP, diverifikasi/dikalibrasi Admin. Rentan = lansia ≥ 60 tahun, balita/anak < 18 tahun, penyandang disabilitas, ibu hamil/menyusui, penyintas bencana; satu orang dihitung sekali | RD-02 |
| L Lama menunggu | Lama pengajuan menunggu sejak terverifikasi | hari = floor((t − waktu_terverifikasi_pertama) / 24 jam); L = min(100, round_half_up(hari × 100 / 30)) | waktu_terverifikasi_pertama tidak berubah saat pengajuan kembali TERVERIFIKASI (T-REQ-06) | RD-03 |
| P Pemerataan | Mendahulukan organisasi yang jarang menerima | n90 = jumlah Pengiriman SELESAI ke organisasi dalam 90 hari sebelum t; P = max(0, 100 − 25 × n90) | Data pengiriman | RD-04 |

### 8.4 Skor total

S_eksak = 0,35U + 0,25K + 0,20L + 0,20P (desimal tepat). **S_simpan** = round_half_up(S_eksak, 1 desimal). **S_tampil** = round_half_up(S_simpan, 0 desimal). Bobot berada di konfigurasi; jumlah bobot wajib tepat 1,00.

Contoh: U = 100, K = 92, L = 85, P = 75 → S_eksak = 35 + 23 + 17 + 15 = 90,0 → S_tampil 90.
Contoh: U = 70, K = 33, L = 7, P = 100 → 24,5 + 8,25 + 1,4 + 20 = 54,15 → S_simpan 54,2 → S_tampil 54.

### 8.5 Penentuan kandidat

**Filter kelayakan** (semua harus lolos; alasan gagal disimpan):

| ID | Filter |
|---|---|
| E1 | Hibah TERVERIFIKASI; tidak bertanda; Donatur TERVERIFIKASI (bukan DITANGGUHKAN) |
| E2 | Pengajuan TERVERIFIKASI dengan sisa kebutuhan > 0; organisasi TERVERIFIKASI; tidak bertanda |
| E3 | Item katalog hibah sama dengan item katalog pengajuan (ID sama) [Default RD-05] |
| E4 | Tidak ada konflik kepentingan Admin pemroses (BR-29) dan Donatur bukan CP organisasi tersebut (BR-17) |
| E5 | Jarak haversine antara lokasi jemput hibah dan alamat organisasi ≤ radius: barang 25 km, makanan 10 km [Default RD-05] |
| E6 | Makanan: sisa layak saat t ≥ 3 jam (sehingga TO-02 ≥ 1 jam sebelum batas 2 jam BR-03) [Default RD-05] |
| E7 | Jumlah alokasi = min(jumlah tersedia hibah, sisa kebutuhan) ≥ 1 |
| E8 | Pasangan tidak ditolak Donatur yang sama dalam 30 hari terakhir [Default RD-17 butir j] |

Jarak: haversine, radius bumi 6.371,0 km, koordinat dalam derajat desimal 6 angka, hasil round_half_up 0,1 km.

**Urutan kandidat pengajuan untuk sebuah hibah:**
1. S_simpan menurun;
2. jarak menaik (0,1 km);
3. waktu_terverifikasi_pertama pengajuan menaik;
4. ID pengajuan menaik (pemecah seri terakhir, menjamin urutan total).

Kandidat urutan 1 ditandai "Rekomendasi". Jarak tidak dimasukkan ke dalam S; jarak dipakai sebagai filter (E5) dan pemecah seri. Ini menyelesaikan ketidakjelasan "S dan jarak" di v0.1.

**Urutan kandidat hibah untuk sebuah pengajuan** (tampilan dari sisi pengajuan): jarak menaik → makanan dengan sisa layak terpendek → waktu_terverifikasi hibah menaik → ID hibah menaik.

**Antrean hibah Admin** (FR-032): makanan berdasarkan sisa layak menaik; lalu barang berdasarkan waktu_terverifikasi menaik; seri → ID.

### 8.6 Snapshot dan validitas

- Saat daftar kandidat dibuat, sistem menyimpan untuk setiap kandidat: t, versi konfigurasi, nilai input (urgensi, n, r, waktu_terverifikasi, n90, jarak), komponen, S_eksak, S_simpan, hasil filter.
- Saat T-MAT-01, snapshot kandidat terpilih disalin ke matching dan tidak berubah lagi. Donatur melihat S_tampil dari snapshot ini.
- Perubahan S setelah matching dibuat (karena waktu berjalan atau kalibrasi) **tidak** membatalkan matching.
- Matching DICOCOKKAN dibatalkan (T-MAT-06) bila salah satu pemicu FR-122 terjadi. Selama DALAM_PROSES, field inti terkunci (BR-30): item, jumlah, lokasi jemput, urgensi, n, r. Kalibrasi Admin terhadap pengajuan DALAM_PROSES ditolak sampai pengajuan kembali TERVERIFIKASI.
- Daftar kandidat yang lebih tua dari 15 menit dihitung ulang sebelum Admin dapat mengonfirmasi matching.

### 8.7 Kasus uji acuan

| Kasus | Input | Hasil yang diharapkan |
|---|---|---|
| KU-1 | U Mendesak; n = 40, r = 37; hari = 26; n90 = 1 | K = 93 (92,5 → 93); L = 87 (86,67 → 87); P = 75; S_eksak = 35 + 23,25 + 17,4 + 15 = 90,65 → S_simpan 90,7 → S_tampil 91 |
| KU-2 | Dua kandidat S_simpan 80,0, jarak 3,2 km dan 5,0 km | Jarak 3,2 km menjadi Rekomendasi |
| KU-3 | Dua kandidat S 80,0 dan jarak 3,2 km, terverifikasi 1 Des dan 3 Des | 1 Des lebih dahulu |
| KU-4 | Makanan, jarak 12 km | Tidak lolos E5 dengan alasan "di luar radius 10 km" |
| KU-5 | Hibah 50 unit, pengajuan sisa 20 | Alokasi 20; setelah SELESAI hibah kembali TERVERIFIKASI dengan 30 unit |
| KU-6 | Evaluasi ulang dengan input dan t sama | Hasil identik bit per bit |
| KU-7 | hari = 45 | L = 100 |
| KU-8 | n90 = 5 | P = 0 |

---

### 8.8 Catatan implementasi [v0.3]

- Aritmetika desimal (decimal.js) dengan pembulatan **HALF_UP**: S_simpan 1 desimal, S_tampil 0 desimal. Nilai skor dikirim API sebagai string desimal (`sStored`) dan integer (`sDisplay`).
- Versi algoritma `score-v1`; setiap evaluasi menyimpan snapshot immutable (input, komponen, bobot, versi konfigurasi, waktu).
- Kasus uji acuan KU-1..KU-8 dan contoh §8.4 dijalankan sebagai test otomatis dan lulus (AC-MAT-01).

---

## 9. Data, Visibilitas, dan Retensi

### 9.1 Entitas data konseptual

Bukan skema final; skema ditetapkan di Technical Design.

| Entitas | Atribut kunci | Catatan sensitivitas |
|---|---|---|
| Akun | ID, nama, No. WA, email opsional, kecamatan, hash sandi, status, peran, preferensi | Pribadi |
| ProfilDonatur | akun, status verifikasi, mode anonim, nama tampilan | Pribadi |
| Organisasi | nama, kategori, alamat, koordinat, kecamatan, deskripsi, status | Alamat organisasi: terbatas |
| KeanggotaanCP | akun, organisasi, peran (UTAMA/OPERASIONAL), izin, status, jabatan | Pribadi |
| Berkas | pemilik, jenis, lokasi penyimpanan terenkripsi, masa simpan, hold | Sensitif |
| Pengajuan | organisasi, item, jumlah, terpenuhi, n, r, urgensi, alasan, status, waktu_terverifikasi_pertama | Ringkasan alasan dapat dilihat Donatur |
| Hibah | donatur, item, jumlah, tersalurkan, kondisi, foto, lokasi jemput, batas layak, preferensi metode, status | Lokasi jemput: terbatas |
| SnapshotSkor | lihat 8.6 | Internal |
| Matching | hibah, pengajuan, alokasi, snapshot, anonim (salinan), alasan pemilihan, status | — |
| Pengiriman | matching, metode, jasa, resi/ID pesanan, kurir, perkiraan tiba, bukti, jumlah diterima, status | Kontak kurir: terbatas |
| PenawaranOngkir | pengiriman, nilai, jasa, cara bayar, tenggat, keputusan, CP pemutus | — |
| HasilPeriksa | subjek, kode butir CK, hasil, pemeriksa, waktu, catatan | Internal |
| Banding, Laporan | subjek, jenis, isi, status, peninjau | Pribadi |
| AuditLog | lihat 10.2 | Pseudonim |
| RiwayatPerubahan | lihat 10.2 | Pribadi, dapat diredaksi |
| PetaPseudonim | ID pseudonim ↔ ID akun | Dihapus saat akun dihapus |
| LegalHold | subjek, alasan, Admin, tanggal tinjau, status | Internal |
| Konfigurasi | versi, parameter, pembuat, waktu | Internal |
| Data master | katalog, kecamatan, jasa kirim, mitra, relawan, kata terlarang | — |

### 9.2 Kelas data untuk perubahan Admin (FR-105)

| Kelas | Contoh | Admin boleh mengubah |
|---|---|---|
| 1 Milik pengguna | Nama, No. WA, alamat, isi pengajuan/hibah, foto | Tidak; Admin meminta revisi (PERLU_REVISI) |
| 2 Penilaian | Urgensi terverifikasi, r terverifikasi, hasil periksa | Ya, alasan wajib, riwayat perubahan |
| 3 Operasional | Jasa kirim M2, estimasi/aktual ongkir, jadwal, ID pesanan | Ya, alasan wajib |

### 9.3 Visibilitas data lintas pihak (keputusan A5)

| Data | Donatur | CP (organisasi terkait) | Admin dasar | Admin + izin |
|---|---|---|---|---|
| Nama asli Donatur | sendiri | Tidak bila anonim; nama tampilan bila tidak anonim | Hanya untuk objek di antreannya | `AKSES_IDENTITAS_DONATUR` |
| No. WA / email / alamat Donatur | sendiri | **Tidak pernah** | Untuk koordinasi pengiriman M2 dan verifikasi | `AKSES_IDENTITAS_DONATUR` |
| Lokasi jemput hibah (sering alamat rumah; sensitivitas tinggi) | sendiri | Tidak | Ya (M2) | Ya. Kurir Metode 2 menerima lokasi jemput dan nama panggilan Donatur hanya untuk penjemputan |
| Nama organisasi, kategori, kecamatan | Kategori & kecamatan sebelum setuju; nama setelah setuju | Ya | Ya | Ya |
| Alamat kirim organisasi | Setelah setuju dan hanya Metode 1 | Ya | Ya | Ya |
| Nama & No. WA CP Utama | Setelah setuju dan hanya Metode 1 | Ya | Ya | Ya |
| Kurir: nama, kontak, resi, perkiraan tiba | Ya (M2) | Ya | Ya | Ya |
| Komponen skor | Tidak (S_tampil saja) | S_tampil saja [Default RD-22] | Ya | Ya |
| Berkas KTP/surat | Tidak | Milik sendiri | Tidak | `AKSES_DOKUMEN` |
| Doa/ucapan terima kasih | Ya bila CP mengizinkan | Ya | Ya | Ya |

Koordinasi Metode 1 bersifat satu arah: Donatur menghubungi CP; CP tidak mendapat kontak Donatur. Bila Donatur anonim menghubungi CP lewat WhatsApp pribadinya, nomor Donatur terlihat oleh CP; sistem menampilkan peringatan ini kepada Donatur sebelum menyetujui Metode 1 dan menyarankan Metode 2 bila ingin tetap anonim. Notifikasi dan pesan WA ke CP tidak memuat identitas Donatur anonim. Pembukaan data tercatat DATA_DISCLOSED.

**Risiko re-identifikasi organisasi**: kartu Donatur (kategori + kecamatan) dapat mengidentifikasi organisasi bila di kecamatan itu hanya ada satu organisasi sejenis. Mitigasi bawaan: bila jumlah organisasi TERVERIFIKASI dengan kategori sama di kecamatan tersebut < 3, kartu menampilkan kategori umum "Organisasi sosial" [Default RD-17 butir k].

### 9.4 Retensi dan penghapusan (keputusan A8) [Default RD-10]

| Data | Masa simpan bawaan | Pemicu penghapusan | Dasar pertimbangan |
|---|---|---|---|
| Foto KTP CP / Donatur | 30 hari setelah keputusan verifikasi final (TERVERIFIKASI atau DITOLAK tanpa banding). **[v0.3]** Untuk DITOLAK, 30 hari dihitung sejak **jendela banding berakhir** dan hanya bila tidak ada banding (PD-09) | Job harian | Prinsip pembatasan penyimpanan UU PDP; hasil verifikasi tetap tercatat di HasilPeriksa |
| Surat penunjukan CP, dokumen organisasi | Selama organisasi tidak NONAKTIF/DITOLAK + 1 tahun | Job harian | Dibutuhkan untuk verifikasi ulang |
| Foto hibah, bukti kirim, bukti terima | 2 tahun setelah Pengiriman berstatus akhir | Job harian | Bukti penyaluran dan penanganan sengketa |
| Data akun dan profil | Sampai penghapusan akun (TO-09) | Permintaan pemilik | Hak subjek data |
| Riwayat perubahan (nilai pribadi) | Diredaksi saat akun subjek dihapus; selain itu 2 tahun | Job harian | Akuntabilitas |
| Audit log (pseudonim) | 5 tahun | Job tahunan | Integritas dan akuntabilitas |
| Data agregat dasbor | Tidak dibatasi | — | Tanpa data pribadi |

Keterbatasan: masa simpan di atas adalah usulan konfigurasi dan **belum dikonfirmasi penasihat hukum**; kewajiban retensi lain (misalnya perpajakan untuk mitra) tidak dianalisis. Semua nilai dapat dikonfigurasi tanpa perubahan kode.

**Legal hold**: subjek di bawah hold AKTIF dikecualikan dari semua penghapusan otomatis dan permintaan hapus akun ditunda dengan pemberitahuan kepada pemilik (tanpa rincian perkara). Hold wajib ditinjau ≤ 90 hari; setelah DICABUT, penghapusan yang tertunda dijalankan pada job berikutnya.

### 9.5 Kategori organisasi [Default RD-16]

Masjid/Musala; Panti asuhan; Panti wreda; Yayasan sosial; Komunitas warga (RT/RW); Lembaga pendidikan nonformal; Dapur umum/Posko bencana; Lainnya (keterangan wajib).

---

### 9.6 Perlindungan data di implementasi [v0.3]

- Data pribadi (No. WA, alamat, identitas Donatur) dienkripsi per kolom (AES-256-GCM); pencarian No. WA memakai indeks buta (HMAC).
- Berkas dienkripsi per berkas (*envelope encryption*), metadata lokasi EXIF dihapus, jenis berkas diperiksa dari isi, dan diakses melalui URL sementara yang tercatat.
- Penghapusan akun memakai *tombstone* + penghancuran kunci (*crypto-shredding*); akun yang dihapus dicatat agar penghapusan dapat diulang setelah pemulihan backup.
- Notifikasi yang sudah dibaca dihapus setelah 180 hari.
- Kunci enkripsi diambil dari konfigurasi lingkungan; pemindahan ke layanan KMS dilakukan saat penyedia cloud ditetapkan (PD-05).

---

## 10. Notifikasi, Audit, Data Sensitif, dan Daftar Periksa

### 10.1 Notifikasi

| Peristiwa | Penerima | Kanal |
|---|---|---|
| OTP | Pemilik nomor | WA |
| Hasil verifikasi (Donatur, organisasi, CP, pengajuan, hibah, banding) | Subjek / CP Utama + CP `KELOLA_PENGAJUAN` (untuk pengajuan) | WA + Push + dalam aplikasi |
| Matching baru, pengingat tenggat | Donatur | Push + dalam aplikasi |
| Matching disetujui / kedaluwarsa / dibatalkan | Donatur, CP Utama, CP `KELOLA_PENGAJUAN` | Push + dalam aplikasi |
| Penawaran ongkir & revisi | CP Utama + CP `SETUJUI_ONGKIR` | WA + Push |
| Ongkir disetujui/ditolak/kedaluwarsa | Donatur (M1) / Admin (M2) | Push |
| Dikirim | CP Utama + CP `KELOLA_PENERIMAAN` | WA + Push |
| Pengingat & eskalasi konfirmasi | CP berizin; Admin | WA + Push / antrean |
| Selesai | Donatur, CP | Push |
| Pengiriman gagal / dibatalkan | Donatur, CP, Admin | Push |
| Undangan CP | No. WA undangan | WA |
| Penghapusan akun | Pemilik | WA |

Isi notifikasi ke CP mematuhi FR-136.

### 10.2 Audit log dan riwayat perubahan (BR-10, BR-27)

**Audit log** (append-only, hash berantai): `id`, `waktu`, `aktor_pseudonim`, `peran_aktor`, `kode_aksi`, `tipe_objek`, `id_objek`, `status_lama`, `status_baru`, `kode_alasan`, `ref_riwayat_perubahan`, `hash_sebelumnya`, `hash`.

Dilarang di audit log: nama, No. WA, email, alamat, isi berkas, NIK, OTP, sandi/hash sandi, token sesi, URL bertanda tangan, teks bebas.

**Riwayat perubahan** (terpisah, dapat diredaksi): nilai lama/baru field, teks alasan bebas, tujuan akses berkas. Akses: Admin `LIHAT_RIWAYAT_PERUBAHAN`.

**Kode aksi minimal**: semua event di §7.2, ditambah LOGIN_SUCCESS, LOGIN_FAILED, FILE_ACCESSED, DONOR_IDENTITY_ACCESSED, DATA_DISCLOSED, CP_PERMISSION_CHANGED, CP_PRIMARY_TRANSFERRED, CHECKLIST_RECORDED, SCORE_CALIBRATED, CONFIG_CHANGED, ADMIN_REQUESTED, ADMIN_APPROVED, LEGAL_HOLD_PLACED, LEGAL_HOLD_RELEASED, RETENTION_DELETED, REDACTED, FLAG_SET, FLAG_CLEARED, INTEGRITY_CHECKED.

### 10.3 Penghapusan vs integritas audit

1. Audit log tidak pernah diubah atau dihapus sebelum masa simpannya; karena isinya pseudonim dan tanpa data pribadi, penghapusan akun tidak memerlukan perubahan entri audit dan rantai hash tetap utuh.
2. Saat akun dihapus: data akun, profil, berkas, dan nilai pribadi di riwayat perubahan dihapus/diredaksi (redaksi dicatat REDACTED); entri **PetaPseudonim** dihapus sehingga pseudonim di audit tidak lagi dapat dihubungkan ke orang.
3. Riwayat perubahan menyimpan hash dari isinya di audit log (`ref_riwayat_perubahan` + hash); setelah redaksi, audit tetap membuktikan bahwa perubahan terjadi, kapan, dan oleh pseudonim mana, tanpa mengungkap isi.
4. Rantai hash yang melewati masa simpan 5 tahun ditutup dengan entri penutup (checkpoint) sebelum dihapus per segmen.
5. Keterbatasan: data yang sudah dibuka kepada pihak lain (misalnya alamat organisasi yang diterima Donatur Metode 1) tidak dapat ditarik kembali oleh sistem.

### 10.4 Daftar periksa Admin (keputusan A4)

W = wajib lolos; O = opsional/informasi. Daftar dapat ditambah lewat konfigurasi; butir W di bawah tidak dapat dihapus tanpa revisi SKPL.

| Kode | Butir | Sifat |
|---|---|---|
| **CK-DON** Verifikasi Donatur | | |
| CK-DON-01 | No. WA terverifikasi OTP | W |
| CK-DON-02 | Nama wajar dan konsisten (bukan nama samaran yang menyesatkan) | W |
| CK-DON-03 | Tidak cocok dengan akun DITOLAK/DITANGGUHKAN (No. WA/nama) | W |
| CK-DON-04 | Tidak ada laporan penyalahgunaan terbuka | W |
| CK-DON-05 | Indikator permintaan KTP: (a) kecocokan dengan akun ditolak/ditangguhkan; (b) laporan penyalahgunaan terbuka; (c) ≥ 2 hibah sebelumnya ditolak karena tidak layak; (d) inkonsistensi data tanpa penjelasan. Bila salah satu terpenuhi, KTP wajib diperiksa | W (bila terpicu) |
| **CK-ORG** Verifikasi organisasi | | |
| CK-ORG-01 | Nama, kategori, alamat lengkap dan konsisten dengan bukti | W |
| CK-ORG-02 | Minimal satu bukti FR-084 sah dan terbaca | W |
| CK-ORG-03 | Titik lokasi sesuai alamat (selisih ≤ 1 km) | W |
| CK-ORG-04 | Kandidat duplikat (FR-089) sudah ditinjau | W |
| CK-ORG-05 | CP Utama TERVERIFIKASI | W |
| CK-ORG-06 | Verifikasi lapangan (bila dipilih sebagai bukti) | O |
| **CK-CP** Verifikasi CP | | |
| CK-CP-01 | Nama di KTP sesuai nama akun | W |
| CK-CP-02 | Surat penunjukan/keterangan dari organisasi yang sama dan terbaca | W |
| CK-CP-03 | No. WA terverifikasi OTP | W |
| CK-CP-04 | Tidak tercatat sebagai CP organisasi lain yang aktif | W |
| **CK-ITM** Validasi hibah | | |
| CK-ITM-01 | Foto sesuai item katalog dan jumlah wajar | W |
| CK-ITM-02 | Kondisi layak pakai/konsumsi | W |
| CK-ITM-03 | Makanan: halal, tersegel, batas layak ≥ 2 jam | W (makanan) |
| CK-ITM-04 | Lokasi jemput dalam wilayah uji coba | W |
| CK-ITM-05 | Tidak termasuk barang terlarang (senjata, obat keras, barang berbahaya, minuman beralkohol) | W |
| **CK-REQ** Validasi pengajuan | | |
| CK-REQ-01 | Organisasi dan CP pembuat TERVERIFIKASI dan berizin | W |
| CK-REQ-02 | Item dan jumlah wajar terhadap jumlah penerima manfaat | W |
| CK-REQ-03 | Urgensi dan jumlah rentan didukung alasan/bukti; dikalibrasi bila perlu | W |
| CK-REQ-04 | Teks lolos filter adab (FR-015) | W |
| CK-REQ-05 | Tidak ada pengajuan ganda untuk kebutuhan yang sama | W |
| **CK-MAT** Validasi matching | | |
| CK-MAT-01 | Donatur & organisasi masih TERVERIFIKASI, tanpa tanda | W |
| CK-MAT-02 | Item sama, alokasi benar | W |
| CK-MAT-03 | Jarak dan metode kirim masuk akal (Metode 2: jasa kirim tersedia ke alamat organisasi) | W |
| CK-MAT-04 | Tidak ada konflik kepentingan (BR-17, BR-29) | W |
| CK-MAT-05 | Bila bukan rekomendasi: alasan tertulis | W (bila berlaku) |
| CK-MAT-06 | Makanan: sisa layak cukup untuk respons dan kirim | W (makanan) |
| **CK-SHP** Validasi pengiriman | | |
| CK-SHP-01 | Ongkir: penawaran terakhir DISETUJUI dan nilai aktual ≤ nilai disetujui, atau tanpa ongkir | W |
| CK-SHP-02 | Rincian jasa, resi/ID pesanan lengkap | W |
| CK-SHP-03 | Bukti kirim sesuai FR-097 | W |
| CK-SHP-04 | Makanan masih dalam batas layak | W (makanan) |
| CK-SHP-05 | Bukti terima sesuai, tanpa wajah, jumlah diterima tercatat | W (sebelum SELESAI) |

Untuk Metode 1, CK-SHP-01..04 dinilai sistem secara otomatis saat Donatur menandai DIKIRIM (pemeriksaan kelengkapan); Admin meninjaunya di CK-SHP-05 sebelum SELESAI. Untuk Metode 2, Admin mengisi CK-SHP-01..04 sebelum DIKIRIM.

### 10.5 Rumus metrik publik [Default RD-19]

| Metrik | Rumus |
|---|---|
| Rasio tepat sasaran | Pengiriman SELESAI dengan jumlah diterima = alokasi dan checklist "layak" = ya ÷ seluruh Pengiriman SELESAI, per bulan |
| Median waktu ke matching | Median (waktu T-MAT-02 − waktu_terverifikasi_pertama pengajuan) untuk matching yang disetujui dalam bulan tersebut |
| Jumlah penyaluran | Jumlah Pengiriman SELESAI |


---

### 10.6 Catatan implementasi [v0.3]

- Notifikasi dibuat melalui *outbox* di transaksi yang sama dengan perubahan status, lalu dikirim ke kotak notifikasi dalam aplikasi dan WhatsApp, dengan pencegahan duplikat.
- Web Push (FR-052) belum tersedia; kanal yang aktif adalah notifikasi dalam aplikasi dan WhatsApp.
- Akses identitas Donatur oleh Admin mensyaratkan izin `AKSES_IDENTITAS_DONATUR`, kode/teks tujuan, dan step-up segar; setiap akses diaudit dengan ID pseudonim.
- Pemeriksaan integritas audit tersedia harian (job) dan sesuai permintaan Admin.

---

## 11. Antarmuka Eksternal

### 11.1 Antarmuka pengguna

Acuan UI adalah Figma "ICT - Islam" (89 frame), dibaca saja. Layar yang **belum ada** di Figma dan perlu dirancang desainer diberi ID layar SC-N agar dapat ditelusuri. Perubahan Figma adalah wewenang PM dan desainer; analis tidak mengubah Figma.

| ID | Layar baru / perluasan | FR | Frame acuan |
|---|---|---|---|
| SC-N01 | Registrasi & profil organisasi | FR-080, FR-088 | menggantikan F 2A (Penerima) |
| SC-N02 | Unggah bukti organisasi dan bukti CP | FR-084, FR-085 | — |
| SC-N03 | Kelola CP: undang, atur izin, alih CP Utama, nonaktifkan | FR-107, FR-108, FR-118, FR-119 | — |
| SC-N04 | Antrean & verifikasi Donatur/organisasi/CP dengan daftar periksa | FR-025, FR-120 | perluasan F 5A-1 |
| SC-N05 | Kurasi hibah (CK-ITM) | FR-027 | DL-29 |
| SC-N06 | Panel kandidat, penjelasan skor, cross-check sebelum match | FR-031, FR-066, FR-103, FR-121 | perluasan F 5A-3-Modal-Match |
| SC-N07 | Pilih metode kirim saat daftar hibah dan saat setujui matching, dengan peringatan anonimitas Metode 1 | FR-090, FR-036, FR-125 | menggantikan opsi F 4D-3 |
| SC-N08 | Rincian pengiriman Metode 1 (Donatur) | FR-091, FR-097 | — |
| SC-N09 | Rincian pengiriman Metode 2 dan pemesanan kurir (Admin) | FR-092, FR-124 | — |
| SC-N10 | Persetujuan/penolakan ongkir dan persetujuan ulang (CP) | FR-093–FR-095 | — |
| SC-N11 | Laporan kendala dan selisih ongkir | FR-049, FR-134 | — |
| SC-N12 | Eskalasi Admin (rincian tertunda, konfirmasi, selisih) | FR-135, FR-138 | — |
| SC-N13 | Kelola Admin & izin khusus, permintaan menunggu persetujuan | FR-131 | — |
| SC-N14 | Legal hold dan retensi | FR-128, FR-129 | — |
| SC-N15 | Konfigurasi berversi | FR-060 | — |
| SC-N16 | Pemilih peran aktif | FR-132 | — |

Penyesuaian teks di frame yang ada: "L • Lokasi" → "Lama menunggu"; "Konfirmasi & Selesaikan" (F 3P-8) → "Konfirmasi penerimaan"; "Jumlah Tanggungan Keluarga" → "Jumlah penerima manfaat" dan "Jumlah rentan"; nama individu (mis. "Ibu S.A.") → kategori organisasi; pilihan titik terima oleh penerima (F 3P-4) dihapus; skor "kecocokan %" tidak ditampilkan; login dengan email (F 2B) dihapus.

### 11.2 Antarmuka perangkat lunak

| Layanan | Kegunaan | Catatan |
|---|---|---|
| WhatsApp gateway | OTP dan pesan penting | Penyedia dan anggaran: RD-12. **[v0.3]** Ditetapkan saat deployment (PD-04); sebelum itu pengirim simulasi untuk development/demo, yang ditolak sistem pada mode production |
| Web Push | Notifikasi status | iOS memerlukan PWA terpasang |
| Penyimpanan objek | Berkas terenkripsi, URL bertanda tangan | **[v0.3]** S3-compatible di production; penyimpanan lokal hanya untuk development |
| Geocoding | Koordinat alamat dan kecamatan | Jarak dihitung lokal (haversine). **[v0.3]** Konversi lokasi → kecamatan (FR-116) belum tersedia; klien memakai pin peta + daftar kecamatan |
| Layanan kurir | **Tidak diintegrasikan di MVP**; pemesanan manual oleh Admin/organisasi, data dicatat | Dukungan bayar oleh penerima: RD-11 |
| Pembayaran | **Tidak ada** | BR-11, A9 |

### 11.3 Antarmuka komunikasi

Semua komunikasi klien–server melalui HTTPS (NFR-001) dengan RESTful API (NFR-018). Kontrak API final ditetapkan di Technical Design. **[v0.3]** Kontrak yang berlaku adalah `docs/api/openapi.yaml` (128 operasi), dihasilkan dari kode.

---

## 12. Kebutuhan Non-Fungsional

| ID | Kategori | Kebutuhan | Target terukur | Verifikasi |
|---|---|---|---|---|
| NFR-001 | Keamanan | Semua lalu lintas HTTPS (TLS 1.2+) | 100% endpoint; HTTP dialihkan | Uji pemindaian |
| NFR-002 | Keamanan | Sandi disimpan dengan hash adaptif ber-salt | Tidak ada sandi asli di penyimpanan | Tinjauan kode |
| NFR-003 | Keamanan | RBAC §6 ditegakkan di server | Semua baris §6.2–6.4 memiliki uji otorisasi negatif | Uji otomatis |
| NFR-004 | Keamanan | Berkas terenkripsi; akses URL bertanda tangan TO-12; watermark | — | Uji akses kedaluwarsa |
| NFR-005 | Privasi | Patuh UU PDP: consent, minimisasi, hak akses/koreksi/hapus | Retensi §9.4 | Tinjauan |
| NFR-006 | Privasi | Pembukaan data bertahap §9.3; anonimitas Donatur (FR-136) | 0 field identitas di respons CP untuk Donatur anonim | Uji kontrak |
| NFR-007 | Privasi | Dasbor publik agregat | Ambang sel minimum 5 | Uji |
| NFR-008 | Integritas | Audit log append-only, hash berantai | Pemeriksaan integritas harian | Uji perusakan |
| NFR-009 | Integritas | Status hanya berubah lewat transisi §7.2 | Transisi lain ditolak | Uji state machine |
| NFR-010 | Integritas | Keunikan organisasi dan pencegahan matching ganda | Uji konkurensi 2 permintaan simultan → 1 berhasil | Uji |
| NFR-011 | Kinerja | Halaman utama dimuat cepat pada jaringan seluler | ≤ 3 detik (persentil 75) pada profil 4G lambat (1,6 Mbps, RTT 150 ms) | Uji Lighthouse/sejenis |
| NFR-012 | Kinerja | Waktu respons API | p95 ≤ 500 ms baca, ≤ 1.000 ms tulis, ≤ 2.000 ms daftar kandidat, pada 50 pengguna bersamaan | Uji beban |
| NFR-013 | Ketersediaan | PWA dapat dipasang; draf offline | — | Uji |
| NFR-014 | Ketersediaan | Uptime | ≥ 99,0% per bulan di luar pemeliharaan terjadwal (diumumkan ≥ 24 jam) | Pemantauan |
| NFR-015 | Skalabilitas | Satu wilayah uji coba; tidak menghalangi skala lebih luas | Wilayah dari konfigurasi (RD-20) | Tinjauan desain |
| NFR-016 | Keandalan | Job batas waktu & notifikasi andal | Job ≤ 5 menit setelah tenggat; retry 3× | Uji |
| NFR-017 | Keandalan | Backup & pemulihan | RPO ≤ 24 jam, RTO ≤ 8 jam; uji pemulihan tiap 3 bulan | Uji pemulihan |
| NFR-018 | Pemeliharaan | Frontend–backend terpisah lewat RESTful API | — | Tinjauan |
| NFR-019 | Pemeliharaan | Parameter dapat dikonfigurasi dan berversi | Daftar §8, §7.4, §9.4 | Uji |
| NFR-020 | Usabilitas | Mobile-first, untuk literasi digital rendah | Layar minimal lebar 360 px | Uji |
| NFR-021 | Usabilitas | Bahasa santun, tidak menghakimi | Tinjauan teks | Tinjauan |
| NFR-022 | Aksesibilitas | Teks 125%; kontras | Kontras teks ≥ 4,5:1 | Uji |
| NFR-023 | Kepatuhan | Implementasi nyata memerlukan kemitraan lembaga | Di luar prototipe | — |
| NFR-024 | Lokalisasi | Bahasa Indonesia | 100% teks UI | Tinjauan |
| NFR-025 | Keuangan | Tidak ada saldo, pembayaran, atau perantara uang | Tidak ada field/endpoint pembayaran | Tinjauan |
| NFR-026 | Keandalan | Operasi tulis yang dapat dikirim ulang idempoten | Kunci idempotensi berlaku 24 jam | Uji |
| NFR-027 | Privasi | Respons API disaring per peran, tahap, metode | — | Uji kontrak |
| NFR-028 | Keamanan | Batas percobaan login dan OTP | FR-061, FR-137 | Uji |
| NFR-029 | Determinisme | Perhitungan skor dan urutan deterministik dengan aritmetika desimal | KU-1..KU-8 lulus; hasil identik antar-eksekusi | Uji |
| NFR-030 | Keamanan | Izin CP dan Admin dievaluasi pada setiap permintaan (tidak di-cache melewati sesi) | Pencabutan izin efektif ≤ 1 permintaan berikutnya | Uji |
| NFR-031 | Privasi | Audit log tanpa data pribadi/rahasia (BR-27) | Pemindaian otomatis pola No. WA/NIK/email pada audit uji = 0 temuan | Uji |
| NFR-032 | Privasi | Retensi otomatis | Job harian; keterlambatan penghapusan ≤ 48 jam dari jatuh tempo | Pemantauan |
| NFR-033 | Keandalan | Konkurensi keputusan (ongkir, respons matching, konfirmasi) | Keputusan pertama menang; keputusan kedua ditolak dengan pesan | Uji konkurensi |
| NFR-034 | Keamanan | Akses berkas dan identitas Donatur dapat diaudit | 100% akses menghasilkan event | Uji |

---

## 13. Matriks Keterlacakan


### 13.1 FR → modul → dasar → use case

| FR | Modul | Prioritas | Dasar | Use case |
|---|---|---|---|---|
| FR-002 | M01 | Must | S2; F 2A; P1-16; P2-01 | UC-01, UC-04 |
| FR-003 | M01 | Must | F 2B; T02 M-14 | UC-02 |
| FR-004 | M01 | Must | F 2B-1 | UC-02 |
| FR-005 | M03 | Must | S2; P1-10; A4 | UC-05, UC-06 |
| FR-008 | M16 | Must | P2-01 | UC-01 |
| FR-009 | M16 | Must | S2; T02 m-09 | UC-01, UC-23 |
| FR-010 | M16 | Should | D6 | UC-23 |
| FR-011 | M01 | Must | P1-15; T02 M-11; A5 | UC-26 |
| FR-013 | M04 | Must | BR-07 | UC-07 |
| FR-014 | M04 | Should | BR-07; F 3P-9 | UC-21 |
| FR-015 | M04 | Should | BR-09 | UC-07 |
| FR-016 | M04 | Should | F 3P-5; P1-05 | UC-07 |
| FR-017 | M04 | Must | F; P1-09 | UC-07, UC-08 |
| FR-018 | M04 | Must | P1-10 | UC-08 |
| FR-019 | M04 | Must | §7.2 T-REQ-07 | UC-08 |
| FR-020 | M05 | Must | S2; P2-08 | UC-10 |
| FR-021 | M05 | Must | S2; D5 | UC-10 |
| FR-024 | M05 | Must | BR-30 | UC-10 |
| FR-025 | M03 | Must | S2; F 5A-1; A4 | UC-06 |
| FR-026 | M03 | Must | A8; BR-26 | UC-06 |
| FR-027 | M03 | Must | S2; A4 | UC-09, UC-11 |
| FR-028 | M03 | Should | D4 | UC-06 |
| FR-029 | M06 | Must | S1, S2; A6; BR-25 | UC-09 |
| FR-030 | M14 | Should | D4; F 5A | UC-24 |
| FR-031 | M07 | Must | A6; P1-12 | UC-12 |
| FR-032 | M07 | Must | S2; D4 | UC-12 |
| FR-033 | M07 | Must | S2 | UC-13 |
| FR-034 | M07 | Must | S2 | UC-13 |
| FR-035 | M07 | Must | BR-04; P1-05 | UC-13 |
| FR-036 | M07 | Must | A3; P1-05 | UC-13 |
| FR-037 | M07 | Must | P2-07 | UC-13 |
| FR-038 | M07 | Must | BR-05 | UC-13 |
| FR-039 | M07 | Should | BR-18 | UC-13 |
| FR-040 | M07 | Should | D4 | UC-25 |
| FR-041 | M07 | Must | A5; BR-08 | UC-13, UC-23 |
| FR-042 | M07 | Must | S2 | UC-24 |
| FR-043 | M08 | Must | A7 | UC-18 |
| FR-044 | M08 | Must | A5 | UC-18 |
| FR-045 | M09 | Must | S2; F 3P-8; A2 | UC-19 |
| FR-046 | M09 | Must | BR-06 | UC-20 |
| FR-048 | M09 | Must | BR-09 | UC-20 |
| FR-049 | M09 | Must | GAP-20 | UC-19 |
| FR-050 | M10 | Must | S2; F 3P-9 | UC-21 |
| FR-051 | M10 | Should | S2 | UC-21 |
| FR-052 | M11 | Must | S2; P1-16 | Lintas UC |
| FR-053 | M11 | Must | P1-16 | Lintas UC |
| FR-054 | M13 | Must | BR-10 | Lintas UC |
| FR-055 | M14 | Should | S2; P2-09 | UC-24 |
| FR-056 | M14 | Could | S2 | UC-24 |
| FR-058 | M15 | Should | P1-14 | UC-26 |
| FR-059 | M15 | Should | F 5A-8 | UC-26 |
| FR-060 | M06 | Must | NFR-019 | UC-26 |
| FR-061 | M01 | Must | F 2A-1; P1-16 | UC-01 |
| FR-062 | M15 | Must | P1-13 | UC-26 |
| FR-063 | M15 | Must | F 2A | UC-26 |
| FR-064 | M04 | Must | F 3P-5, 4D-3 | UC-07, UC-10 |
| FR-065 | M05 | Should | F 4D-3 | UC-10 |
| FR-066 | M07 | Must | A6 | UC-12 |
| FR-067 | M09 | Could | F 3P-8 | UC-19 |
| FR-068 | M16 | Must | P2-10; A8 | UC-23 |
| FR-069 | M16 | Should | F 3P-10 | UC-23 |
| FR-070 | M16 | Should | F 3P-10 | UC-23 |
| FR-071 | M16 | Must | F 4D-9; A5 | UC-04, UC-23 |
| FR-072 | M03 | Must | F 5A-1 | UC-06 |
| FR-073 | M13 | Must | F 5A-7 | Lintas UC |
| FR-074 | M10 | Must | BR-16 | UC-21 |
| FR-075 | M15 | Should | F 5A-8 | UC-26 |
| FR-076 | M15 | Should | F 5A-8 | UC-26 |
| FR-077 | M14 | Could | F 5A | UC-24 |
| FR-078 | M14 | Could | F 5A | UC-24 |
| FR-079 | M04 | Should | F 0E | UC-07 |
| FR-080 | M02 | Must | A1; P1-01 | UC-03 |
| FR-081 | M02 | Must | A1, A2 | UC-03 |
| FR-082 | M02 | Must | P1-01 | UC-03 |
| FR-083 | M02 | Must | P1-01 | UC-03 |
| FR-084 | M03 | Must | P1-02; A1 | UC-03 |
| FR-085 | M03 | Must | P1-02 | UC-03 |
| FR-086 | M03 | Must | BR-01; A2 | UC-07 |
| FR-087 | M04 | Must | S2; F 3P-3; P1-13; A2 | UC-07 |
| FR-088 | M02 | Must | A2; T02 M-07 | UC-22 |
| FR-089 | M02 | Must | BR-02 | UC-03, UC-06 |
| FR-090 | M05 | Must | A3 | UC-10 |
| FR-091 | M08 | Must | A3; BR-21 | UC-14 |
| FR-092 | M08 | Must | A3 | UC-15 |
| FR-093 | M08 | Must | A3; P1-16 | UC-16 |
| FR-094 | M08 | Must | A2, A3; BR-12 | UC-16 |
| FR-095 | M08 | Must | A3; BR-13 | UC-17 |
| FR-096 | M08 | Must | BR-11 | UC-19 |
| FR-097 | M08 | Must | BR-06 | UC-18 |
| FR-098 | M08 | Must | A3; BR-14 | UC-16 |
| FR-099 | M08 | Must | A3; BR-10 | Lintas UC |
| FR-100 | M03 | Must | P1-03; A4 | UC-05 |
| FR-101 | M03 | Must | A4 | UC-05 |
| FR-102 | M03 | Must | A4 | UC-06 |
| FR-103 | M07 | Must | A4 | UC-12 |
| FR-104 | M03 | Must | A4; BR-23 | UC-05 |
| FR-105 | M03 | Must | P1-04; BR-15 | UC-09 |
| FR-106 | M03 | Must | A4 | UC-25 |
| FR-107 | M02 | Must | A1, A2 | UC-22 |
| FR-108 | M02 | Must | P2-10; T02 M-18 | UC-22 |
| FR-109 | M06 | Must | P1-11; A6 | UC-09 |
| FR-110 | M06 | Must | F 5A-5; BR-15 | UC-09 |
| FR-111 | M07 | Must | P1-12; A6 | UC-12 |
| FR-112 | M08 | Must | A7 | UC-13 |
| FR-113 | M08 | Must | A7 | UC-16 |
| FR-114 | M15 | Must | A3 | UC-15, UC-26 |
| FR-115 | M12 | Must | NFR-004; F | Lintas UC |
| FR-116 | M15 | Should | F 2A-Modal | UC-01, UC-26 |
| FR-117 | M15 | Must | P1-12; A6 | UC-26 |
| FR-118 | M02 | Must | A2; BR-20 | UC-22 |
| FR-119 | M02 | Must | A2; T02 M-18 | UC-22 |
| FR-120 | M03 | Must | A4; BR-23 | UC-05, UC-06, UC-11 |
| FR-121 | M06 | Must | A6 | UC-12 |
| FR-122 | M07 | Must | BR-30; A6 | UC-12 |
| FR-123 | M04 | Must | A6; T02 M-02 | UC-20 |
| FR-124 | M08 | Must | A3; BR-22; P1-07 | UC-17 |
| FR-125 | M08 | Must | A3, A5 | UC-14 |
| FR-126 | M08 | Must | A7 | UC-14 |
| FR-127 | M05 | Must | BR-03; T02 B-04 | UC-14 |
| FR-128 | M12 | Must | A8 | UC-25 |
| FR-129 | M12 | Must | A8; BR-28 | UC-23, UC-25 |
| FR-130 | M13 | Must | A8; BR-27 | Lintas UC |
| FR-131 | M01 | Must | P1-15; T02 M-11; A5 | UC-26 |
| FR-132 | M01 | Must | P2-02; T02 M-09; BR-29 | UC-02 |
| FR-133 | M03 | Must | T02 B-04 | UC-25 |
| FR-134 | M08 | Must | A3 | UC-19 |
| FR-135 | M09 | Must | BR-06 | UC-19 |
| FR-136 | M07 | Must | A5; BR-24 | UC-13, UC-16, UC-19 |
| FR-137 | M01 | Must | NFR-028 | UC-02 |
| FR-138 | M08 | Should | A7 | UC-14, UC-15 |
| FR-139 | M02 | Should | T02 B-04 | UC-22 |


### 13.2 Aturan bisnis → FR

| BR | FR penegak |
|---|---|
| BR-01 | FR-086, FR-005, FR-027 |
| BR-02 | FR-089, FR-083 |
| BR-03 | FR-021, FR-127, E6 |
| BR-04 | FR-035, FR-036, FR-136 |
| BR-05 | FR-038, FR-034 |
| BR-06 | FR-045, FR-046, FR-097, FR-135 |
| BR-07 | FR-013, FR-014, FR-018 |
| BR-08 | FR-041, FR-136 |
| BR-09 | FR-015, FR-048 |
| BR-10 | FR-054, FR-073, FR-099, FR-130 |
| BR-11 | FR-096, NFR-025 |
| BR-12 | FR-094, FR-124, T-SHP-04/06 |
| BR-13 | FR-095, T-SHP-07..09 |
| BR-14 | FR-098, FR-125, FR-126 |
| BR-15 | FR-105, FR-110 |
| BR-16 | FR-074, FR-131 |
| BR-17 | E4, CK-MAT-04 |
| BR-18 | FR-039, FR-040 |
| BR-19 | T-ORG-03, CK-ORG-05, FR-119 |
| BR-20 | FR-118, §6.2 |
| BR-21 | FR-091 |
| BR-22 | FR-092, FR-124, FR-134 |
| BR-23 | FR-120, CK-xxx |
| BR-24 | FR-136, FR-044 |
| BR-25 | FR-029, FR-031, FR-121, §8 |
| BR-26 | FR-026, FR-072 |
| BR-27 | FR-130, NFR-031 |
| BR-28 | FR-128, FR-129 |
| BR-29 | FR-131, FR-074, §6.5 |
| BR-30 | FR-024, FR-122, §8.6 |

### 13.3 Keputusan PM → kebutuhan

| Keputusan | BR | FR | Bagian |
|---|---|---|---|
| A1 Organisasi & multi-CP | BR-01, BR-19 | FR-080–FR-085, FR-107, FR-119 | §4.2, §7.2.3–7.2.4 |
| A2 CP Utama & izin eksplisit | BR-20 | FR-086, FR-087, FR-094, FR-045, FR-118, FR-119 | §6.2 |
| A3 Metode & ongkir | BR-11–BR-14, BR-21, BR-22 | FR-090–FR-098, FR-112, FR-113, FR-124–FR-126, FR-134 | §7.2.8 |
| A4 Cross-check & daftar periksa | BR-23 | FR-005, FR-100, FR-103, FR-104, FR-120 | §10.4 |
| A5 Anonimitas Donatur | BR-08, BR-24 | FR-035, FR-036, FR-041, FR-044, FR-136 | §6.3, §9.3 |
| A6 Matching deterministik | BR-25, BR-30 | FR-029, FR-031, FR-066, FR-109, FR-111, FR-121–FR-123 | §8 |
| A7 Transisi pengiriman | BR-12–BR-14 | FR-112, FR-124–FR-127, FR-134, FR-135, FR-138 | §7.2.8, §7.3 |
| A8 Dokumen, retensi, audit | BR-26–BR-28 | FR-026, FR-072, FR-128–FR-130 | §9.4, §10.2–10.3 |
| A9 Ruang lingkup MVP | BR-11 | FR-022 & FR-047 dikeluarkan | §1.2, §15 |

### 13.4 NFR → modul

| NFR | Modul |
|---|---|
| NFR-001, NFR-002, NFR-028, NFR-030 | M01 |
| NFR-003 | Semua |
| NFR-004, NFR-034 | M12, M03 |
| NFR-005, NFR-032 | M16, M12 |
| NFR-006, NFR-027 | M07, M08, M02 |
| NFR-007 | M14 |
| NFR-008, NFR-031 | M13 |
| NFR-009, NFR-033 | M04–M09 |
| NFR-010 | M02, M07 |
| NFR-011–NFR-014, NFR-016–NFR-018, NFR-020–NFR-024, NFR-026 | Lintas modul |
| NFR-015, NFR-019 | M15 |
| NFR-025 | M08 |
| NFR-029 | M06, M07 |

---

## 14. Nilai Bawaan dan Keputusan Residual

**[v0.3]** Seluruh nilai bawaan di bawah **ditetapkan sebagai nilai berlaku** (konfigurasi versi 1) melalui persetujuan tim tanggal 15 Desember 2026 (PD-15). Perubahan nilai dilakukan lewat konfigurasi berversi dengan empat mata (FR-060, PD-08). Catatan v0.2: butir yang belum dapat ditetapkan dari bahan sumber diberi **nilai bawaan konkret** dan ditandai [Default RD-xx]. Rincian alasan, dampak, dan apakah memblokir Technical Design / implementasi ada di dokumen `task-03-residual-decision-register.md`.

| RD | Topik | Bawaan di SKPL | Bagian |
|---|---|---|---|
| RD-01 | Nilai urgensi U | 100 / 70 / 40 | §8.3 |
| RD-02 | Definisi kerentanan K | Proporsi rentan, kategori tetap | §8.3 |
| RD-03 | Rumus L | Linear 30 hari | §8.3 |
| RD-04 | Rumus P | 100 − 25 × kiriman 90 hari | §8.3 |
| RD-05 | Radius & kecocokan item | 25 km / 10 km; item katalog sama | §8.5 |
| RD-06 | Pemenuhan sebagian | Alokasi min(tersedia, sisa) | FR-123 |
| RD-07 | Kuota pengajuan | 2 aktif | BR-07 |
| RD-08 | Batas waktu | TO-01..TO-12 | §7.4 |
| RD-09 | `SETUJUI_ONGKIR` bawaan | Tidak diberikan bawaan | §6.2 |
| RD-10 | Retensi & legal hold | Tabel §9.4 | §9.4 |
| RD-11 | Kurir dengan pembayaran oleh penerima | Varian pemesanan oleh organisasi | FR-124 |
| RD-12 | Penyedia WhatsApp & anggaran | Ditetapkan saat deployment (PD-04) | §11.2 |
| RD-13 | Tanggung jawab kehilangan oleh kurir | ASA KITA mencatat, tidak menanggung | T-SHP-12 |
| RD-14 | Tata kelola Admin | Bootstrap + persetujuan dua Admin, min. 2 Admin | FR-131 |
| RD-15 | Login hanya No. WA | Ya | FR-003 |
| RD-16 | Kategori organisasi | Daftar §9.5 | §9.5 |
| RD-17 | Paket aturan operasional (a–j) | Lihat register | §4 |
| RD-18 | Aturan bias | 2 penolakan berturut-turut | BR-18 |
| RD-19 | Rumus metrik publik | §10.5 | §10.5 |
| RD-20 | Wilayah uji coba | Dari konfigurasi | FR-063 |
| RD-21 | SLA verifikasi & banding | 24 jam | TO-07, TO-08 |
| RD-22 | Visibilitas komponen skor bagi CP | Hanya S_tampil | §9.3 |
| RD-23 | Donatur menanggung ongkir Metode 1 secara sukarela | Tidak dimodelkan (di luar sistem) | FR-091 |

---

## 15. Lampiran: Alias, Penggabungan, dan Kebutuhan yang Dikeluarkan

| ID lama | Perlakuan di v0.2 | Dasar |
|---|---|---|
| FR-001 | Digantikan FR-080–FR-085 (registrasi organisasi + CP) | A1 |
| FR-006 | Digabung ke FR-100 | P1-03 |
| FR-007 | Digantikan FR-089 (deteksi duplikat organisasi) | P1-02 |
| FR-012 | Alias FR-087 | P1-13 |
| FR-022 | **Dikeluarkan** (hibah dana) | A9 |
| FR-023 | Digabung ke FR-090 (preferensi metode) | A3 |
| FR-047 | **Dikeluarkan** (bukti transfer dana) | A9 |
| FR-057 | Digabung ke FR-067 (rating) | F |
| FR-063 | Dipecah: FR-063 (referensi kecamatan), FR-116 (lokasi → kecamatan), FR-117 (koordinat & jarak) | T02 m-10 |
| FR-066 | Diubah: rekomendasi peringkat 1 tanpa skor "kecocokan %" | A6 |
| FR-104 | Digabung ke FR-120 (daftar periksa) | A4 |
| FR-011 | Diperluas menjadi FR-011 / FR-131 | A5, T02 M-11 |
| FR-008 | Pernyataan usia (tanpa wali) | P2-01 |

Fitur di luar ruang lingkup MVP (A9): donasi uang, penggalangan dana, bantuan finansial, payment gateway, pemrosesan pembayaran, integrasi API kurir, perluasan ruang lingkup tanpa persetujuan.

---

## 16. Kriteria Penerimaan dan Bukti Pengujian

Kriteria penerimaan pada tabel FR (§4) tetap berlaku. Bagian ini mencatat kriteria yang **sudah dibuktikan dengan test otomatis**. Test dijalankan pada 15 Desember 2026 (`npm run test:all`, PostgreSQL 16) dengan hasil **9 dari 9 suite, 138 dari 138 test lulus, 0 gagal**. Test dapat diulang kapan saja; hasil terbaru dicatat di `docs/development/IMPLEMENTATION-PROGRESS.md`.

### 16.1 Kriteria penerimaan yang teruji

| ID | Kriteria | Kebutuhan | Bukti (test otomatis) |
|---|---|---|---|
| AC-AUTH-01 | Registrasi → OTP (tidak pernah ada di respons API) → akun AKTIF; OTP sekali pakai; nomor terdaftar ditolak tanpa membocorkan pemilik | FR-002, FR-008, FR-009, FR-061 | e2e `auth-rbac`: registrasi + OTP |
| AC-AUTH-02 | Tanpa sesi → 401; peran tidak sesuai → 403; Admin wajib step-up; token lama dicabut setelah step-up; CSRF wajib untuk sesi cookie | FR-003, FR-137, NFR-003, NFR-030 | e2e `auth-rbac`: RBAC |
| AC-AUTH-03 | POST tanpa `Idempotency-Key` → 400; pengiriman ulang mengembalikan respons identik tanpa membuat data ganda; kunci sama dengan isi berbeda → 422 | FR-079, NFR-026 | e2e `auth-rbac`: Idempotency-Key |
| AC-FLOW | Alur hibah Metode 2 dari pendaftaran organisasi sampai SELESAI; pengajuan TERPENUHI; sisa hibah benar (KU-5); riwayat status lengkap | UC hibah, FR-080..FR-046 | e2e `full-flow` langkah 1–17 |
| AC-MAT-01 | Skor sesuai kasus uji KU-1..KU-8 dan contoh §8.4; hasil identik antar-eksekusi | FR-029, NFR-029 | unit `scoring` |
| AC-MAT-02 | Filter E1–E8 dan urutan peringkat sesuai §8.5 | FR-031, BR-25 | unit `haversine-filters-rank` |
| AC-MAT-03 | Dua permintaan matching paralel untuk pasangan yang sama → tepat satu berhasil, satu ditolak 409 | FR-111, NFR-010 | e2e `full-flow` langkah 7 |
| AC-SHP-01 | Pengiriman berongkir tidak dapat maju tanpa penawaran DISETUJUI | BR-12, FR-093, FR-094 | e2e `full-flow` langkah 9–13 |
| AC-PRIV-01 | Respons CP tidak memuat identitas, kontak, alamat, atau ID Donatur | FR-136, BR-24, NFR-006 | e2e `full-flow` langkah 11 |
| AC-PRIV-02 | Akses KTP dan identitas Donatur oleh Admin mensyaratkan izin + tujuan (+ step-up) dan setiap akses diaudit | FR-026, FR-072, NFR-034 | e2e `full-flow` langkah 3; e2e `support-modules`: audit & privasi |
| AC-AUD-01 | Audit append-only (UPDATE/DELETE/TRUNCATE ditolak); rantai hash valid untuk penulisan paralel; perusakan terdeteksi pada baris tepatnya; catatan bebas dapat diredaksi | FR-073, FR-130, NFR-008, NFR-031 | unit + integration `audit-chain` |
| AC-JOB-01 | Batas waktu matching, penawaran, makanan, dan undangan diproses tepat sekali walau paralel | FR-038, FR-113, FR-127, NFR-016 | integration `jobs` |
| AC-RET-01 | KTP dihapus 30 hari setelah keputusan final kecuali akun di bawah legal hold | FR-129, BR-28, NFR-032 | integration `jobs`: retention.run |
| AC-APL-01 | Banding: pihak tak berhak tidak melihat objek; pemutus awal tidak boleh meninjau; tenggat 30 hari; banding diterima menjalankan transisi pemulihan; banding kebutuhan mendesak membuka satu kuota tambahan | FR-014, FR-050, FR-074, BR-16 | e2e `support-modules`: banding |
| AC-RPT-01 | Laporan penyalahgunaan dan kendala diselesaikan Admin; kendala GAGAL/DITERIMA menjalankan T-SHP-12/T-SHP-13 | FR-049, FR-051 | e2e `support-modules`: laporan |
| AC-NTF-01 | Notifikasi hanya untuk pemiliknya; penanda dibaca; tidak ada duplikat saat outbox diproses ulang | FR-052, FR-053 | e2e `support-modules`: notifikasi |
| AC-PUB-01 | Dasbor publik tanpa nama organisasi; sel < 5 tampil "<5"; KPI Admin dan pencarian ID bekerja | FR-055, FR-030, FR-077, NFR-007 | e2e `support-modules`: dasbor, KPI, pencarian |

### 16.2 Keterlacakan FR → endpoint → test

| FR | Endpoint utama (`/api/v1`) | Test |
|---|---|---|
| FR-002, FR-008, FR-009, FR-061 | `POST /auth/register`, `POST /auth/otp/verify` | AC-AUTH-01 |
| FR-003, FR-137 | `POST /auth/login` | AC-AUTH-02 |
| FR-004 | `POST /auth/password-reset/request`, `/confirm` | belum |
| FR-068 | `POST /me/deletion-request` | AC-JOB-01 (account.erase) |
| FR-070, FR-132 | `GET/PATCH /me`, `POST /me/active-role`, `POST /me/phone-change` | sebagian |
| FR-080, FR-084, FR-085 | `POST /organizations`, `POST /files/upload-intents`, `POST /organizations/current/submit` | AC-FLOW |
| FR-005, FR-025, FR-027 | `GET /admin/queues/{type}`, `PUT /admin/subjects/{type}/{id}/checklist`, `POST …/decision` | AC-FLOW |
| FR-026, FR-072 | `GET /files/{id}/view-url` | AC-PRIV-02 |
| FR-107, FR-118, FR-119, FR-108 | `/organizations/current/invitations`, `…/members/{id}/permissions`, `…/primary-transfer` | sebagian (invite.expire) |
| FR-013, FR-015, FR-016, FR-087 | `POST /aid-requests`, `POST /aid-requests/preview` | AC-FLOW |
| FR-014, FR-050, FR-074 | `POST /appeals`, `POST /admin/appeals/{id}/claim`, `POST /admin/appeals/{id}/decision` | AC-APL-01 |
| FR-017 | `GET /aid-requests/{id}`, `GET /admin/change-history/{id}` | AC-FLOW |
| FR-020, FR-021, FR-024, FR-090 | `POST/PUT /donations`, `POST /donations/{id}/withdraw` | AC-FLOW |
| FR-029, FR-031, FR-121 | `POST /admin/candidate-runs` | AC-MAT-01, AC-MAT-02 |
| FR-060, FR-110 | `/admin/config-versions`, `/admin/aid-requests/{id}/calibration`, `/admin/score-replays` | belum |
| FR-066, FR-103, FR-111 | `POST /admin/matches` | AC-MAT-03 |
| FR-035, FR-036, FR-037, FR-041 | `GET /donor/matches`, `POST …/approve`, `POST …/reject` | AC-FLOW |
| FR-038, FR-033 | job `match.expire` | AC-JOB-01 |
| FR-092, FR-093, FR-094, FR-113 | `PUT /admin/shipments/{id}/method2-details`, `POST /shipments/{id}/quotes/{quoteId}/approve` | AC-SHP-01, AC-JOB-01 |
| FR-091 | `PUT /donor/shipments/{id}/method1-details` | belum |
| FR-095 | `POST /shipments/{id}/fee-revision` | belum |
| FR-124, FR-043, FR-097 | `POST /admin/shipments/{id}/booking`, `POST /shipments/{id}/dispatch` | AC-FLOW |
| FR-136 | `GET /shipments/{id}`, `GET /admin/donors/{id}/identity` | AC-PRIV-01, AC-PRIV-02 |
| FR-045, FR-046, FR-123 | `POST /shipments/{id}/receipt`, `POST /admin/shipments/{id}/complete` | AC-FLOW |
| FR-049, FR-051 | `POST /reports`, `POST /admin/reports/{id}/resolve` | AC-RPT-01 |
| FR-127 | job `food.expire` | AC-JOB-01 |
| FR-052, FR-053 | `GET /notifications`, `POST /notifications/{id}/read` | AC-NTF-01 |
| FR-054, FR-073, FR-130 | `GET /admin/audit-log`, `POST /admin/audit-integrity-checks` | AC-AUD-01 |
| FR-128, FR-129 | `/admin/legal-holds`, job `retention.run` | AC-RET-01 |
| FR-055, FR-030, FR-077 | `GET /public/metrics`, `GET /admin/kpis`, `GET /admin/search` | AC-PUB-01 |
| FR-131 | `GET /admin/admins`, `/admin/admin-requests` | sebagian |

Daftar lengkap 128 operasi API beserta aksesnya: `docs/api/api-endpoint-matrix.md`.

### 16.3 Kriteria yang belum memiliki test otomatis

Metode 1 (pernyataan Rp0 dan penawaran oleh Donatur), revisi ongkir (FR-095), pembatalan oleh Donatur, konfigurasi skor berversi / replay skor / kalibrasi, alih CP Utama dan pengelolaan izin CP, reset sandi dan ganti nomor, penangguhan / tanda / tinjauan bias (FR-039, FR-040, FR-106, FR-133), serta NFR kinerja, ketersediaan, dan aksesibilitas (NFR-011..NFR-015, NFR-020..NFR-022). Kriteria ini tetap berlaku dan diverifikasi secara manual atau pada iterasi berikutnya.

### 16.4 Status NFR

| NFR | Status |
|---|---|
| NFR-002, NFR-006, NFR-007, NFR-008, NFR-010, NFR-026, NFR-029 | Diimplementasikan dan diuji otomatis |
| NFR-003, NFR-009, NFR-031, NFR-033, NFR-034 | Diimplementasikan; sebagian diuji otomatis |
| NFR-004 | Diimplementasikan kecuali watermark pratinjau (FR-072) |
| NFR-005, NFR-025, NFR-027, NFR-028, NFR-030 | Diimplementasikan; belum diuji lengkap |
| NFR-016, NFR-032 | Job berjalan dengan retry; pemantauan keterlambatan belum ada |
| NFR-017 | Prosedur backup/restore manual terdokumentasi (`docs/development/backup-restore.md`); otomatisasi saat deployment (PD-05) |
| NFR-018, NFR-019 | Diimplementasikan |
| NFR-001, NFR-011..NFR-015, NFR-020..NFR-024 | Tanggung jawab infrastruktur dan klien; diverifikasi saat deployment dan pengujian klien |

---

## 17. Status Implementasi, Keputusan Final, dan Persetujuan

### 17.1 Status implementasi kebutuhan

Kebutuhan di bawah **tetap berlaku** tetapi belum diimplementasikan pada rilis MVP ini. Sisanya telah diimplementasikan (125 operasi API lengkap, 3 sebagian; rincian di `docs/api/frontend-api-status.md`).

| Kebutuhan | Status | Catatan |
|---|---|---|
| FR-138, FR-135 | Belum | Eskalasi rincian pengiriman (TO-05) dan pengingat/eskalasi konfirmasi (TO-06), termasuk antrean eskalasi Admin |
| FR-058, FR-059, FR-062/FR-063 (pengelolaan), FR-075, FR-076 | Belum | Pengelolaan relawan, mitra pendukung, kata terlarang, dan kecamatan oleh Admin; data awal diisi melalui migrasi |
| FR-116 | Belum | Konversi lokasi perangkat → kecamatan |
| FR-052 (Web Push) | Sebagian | Notifikasi dalam aplikasi + WhatsApp tersedia; Web Push belum |
| FR-072 | Sebagian | Akses berkas sementara dan teraudit tersedia; watermark pratinjau belum |
| FR-073 | Sebagian | Pemeriksaan integritas tersedia untuk satu segmen rantai |
| FR-055 | Sebagian | Dasbor publik tanpa nama organisasi (PD-12) |
| FR-056, FR-078 | Belum | Indikator S2 dan tren mingguan |
| FR-128 (tinjauan berkala) | Sebagian | Penempatan/pencabutan legal hold tersedia; penanda "lewat jadwal tinjauan" tersedia, job pengingat belum |
| §9.4 (pemulihan backup) | Sebagian | Akun terhapus dicatat; job pengulangan penghapusan setelah restore belum |

### 17.2 Keputusan final

Keputusan berikut ditetapkan Tim Proyek ASA KITA pada 15 Desember 2026 dan menutup seluruh butir terbuka v0.2 dan Task 04. Prinsipnya: perilaku yang sudah diimplementasikan disahkan, dan hal yang bergantung pada pengadaan ditetapkan pada saat deployment.

| ID | Topik | Keputusan |
|---|---|---|
| PD-01 | Metode 1 dengan kurir pihak ketiga tanpa ongkir bagi organisasi | Cukup **pernyataan Donatur** bahwa organisasi tidak dikenai ongkir (disimpan dengan waktu); CP tetap berhak menolak membayar dan melapor (FR-134). Bila ongkir > 0, wajib rincian biaya + persetujuan CP |
| PD-02 | Step-up OTP Admin | **Wajib** setelah login Admin dan untuk tindakan berisiko tinggi (kesegaran 15 menit) |
| PD-03 | Tata kelola Admin | Bootstrap dua Admin pertama hanya melalui CLI server; **minimal tiga Admin aktif sebelum production** |
| PD-04 | Penyedia WhatsApp | Penyedia resmi WhatsApp Business dipilih **saat deployment**. Sebelum itu sistem memakai pengirim simulasi untuk development/demo, yang ditolak pada mode production |
| PD-05 | Cloud, region, KMS | Penyedia dipilih **saat deployment** (region Indonesia diutamakan). Sementara itu kunci enkripsi dari konfigurasi lingkungan; pindah ke KMS saat tersedia |
| PD-06 | Panjang OTP | **4 digit** untuk semua pengguna dan Admin; dapat diubah lewat konfigurasi tanpa perubahan kode |
| PD-07 | Ubah field inti hibah TERVERIFIKASI | Hibah kembali ke DIAJUKAN untuk **verifikasi ulang** |
| PD-08 | Aktivasi konfigurasi skor | Oleh **Admin kedua** yang berbeda dari pembuat versi |
| PD-09 | Retensi KTP untuk keputusan DITOLAK | 30 hari setelah **jendela banding berakhir**, dan hanya bila tidak ada banding |
| PD-10 | Penerimaan kurang dari alokasi | Pengajuan bertambah sebesar jumlah **diterima**; hibah berkurang sebesar jumlah **dialokasikan**; selisih tercatat di konfirmasi penerimaan dan dapat dilaporkan sebagai kendala |
| PD-11 | Uji penetrasi | Dilakukan sebelum uji coba **publik**; anggaran ditetapkan bersama keputusan deployment |
| PD-12 | Nama organisasi di dasbor publik | **Tidak ditampilkan** di MVP |
| PD-13 | Metode login | **Hanya No. WA + kata sandi** (RD-15); desain klien diselaraskan |
| PD-14 | Penamaan layar | Klien memakai ID frame Figma ("F …") dan SC-N01..SC-N21 yang dipetakan di `docs/api/panduan-integrasi-frontend.md` |
| PD-15 | Nilai bawaan RD-01..RD-23 | Ditetapkan sebagai nilai berlaku (konfigurasi versi 1) |

### 17.3 Prasyarat production

Production dijalankan setelah: penyedia WhatsApp ditetapkan (PD-04); penyedia cloud, penyimpanan objek, dan KMS ditetapkan (PD-05); minimal tiga Admin aktif (PD-03); dan uji penetrasi dilakukan sebelum uji coba publik (PD-11). Konfigurasi production menolak berjalan dengan pengirim WhatsApp simulasi, penyimpanan lokal, atau cookie tidak aman.

### 17.4 Persetujuan

| Peran | Nama | Keputusan | Tanggal |
|---|---|---|---|
| Pemilik keputusan | Tim Proyek ASA KITA (kelompok UAS) | **Disetujui** | 15 Desember 2026 |

Dengan persetujuan ini SKPL v0.3 menjadi acuan resmi dan menggantikan SKPL v0.2. Perubahan berikutnya dicatat sebagai versi baru di Riwayat dokumen.

*Akhir dokumen SKPL v0.3.*
