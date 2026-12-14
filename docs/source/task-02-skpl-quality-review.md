# ASA KITA — Task 02: SKPL Quality Review & Readiness Audit

| Item | Nilai |
|---|---|
| Dokumen yang diaudit | `analysis/skpl-v0.1-asa-kita.md` (versi 0.1, 14 Des 2026) |
| Pembanding | `task-01c-p1-decision-preparation.md` (PM Decision Sheet terisi), T01, T01B |
| Auditor | Tim ASA KITA |
| Tanggal | 14 Desember 2026 |
| Status | Hasil audit. **SKPL tidak diubah.** Semua perbaikan menunggu keputusan PM |

**Catatan independensi**: SKPL v0.1 disusun oleh analis yang sama. Untuk mengurangi bias, audit dilakukan baris per baris terhadap PM Decision Sheet dan daftar TBD, dengan fokus pada hal yang **tidak** tertulis (transisi hilang, kriteria kosong, keputusan yang terselip).

**Klasifikasi**
- **BLOCKER**: wajib diselesaikan sebelum technical design atau implementasi area terkait.
- **MAJOR**: harus diperbaiki sebelum SKPL disahkan.
- **MINOR**: perbaikan dokumentasi.

Kolom **Keputusan PM?**: *Ya* = butuh keputusan bisnis PM; *Tidak* = dapat diperbaiki analis lalu ditinjau PM; *Konfirmasi* = analis punya usulan yang cukup kuat, PM cukup menyetujui.

---

## 1. Executive Summary

**Kesimpulan: SKPL v0.1 belum siap disahkan dan belum siap menjadi dasar technical design secara penuh.** Strukturnya sudah lengkap (16 modul, ±110 FR, 23 use case, RBAC, state machine, data, NFR, traceability), dan keputusan P1 sudah tercermin dengan benar di sebagian besar FR. Namun ada **6 BLOCKER**, **18 MAJOR**, dan **12 MINOR**.

Masalah utama:
1. **Lifecycle pengiriman dan ongkir belum lengkap** (B-03). Tidak ada transisi untuk persetujuan ulang, pergantian metode setelah ongkir ditolak, pembatalan pengiriman, dan nasib pengajuan/hibah setelah GAGAL. Ini area paling baru (arahan PM-B) dan paling rawan.
2. **Lifecycle objek lain punya celah** (B-04): status yang didaftar tetapi tidak punya transisi (NONAKTIF, DITANGGUHKAN, DIBATALKAN), hibah makanan kedaluwarsa tanpa status, dan inkonsistensi aturan pembatalan.
3. **Audit log berantai hash bertentangan dengan hak hapus data PDP** (B-05) bila audit menyimpan data pribadi.
4. **Tiga TBD menghalangi modul inti**: hak CP non-utama (B-01), ongkir pada opsi 1 (B-02), dan nilai komponen skor (B-06).
5. **Beberapa TBD atau P2 yang belum diputuskan sudah terselip menjadi keputusan** di SKPL (M-08). Ini melanggar aturan "TBD tidak menjadi keputusan tanpa persetujuan PM" dan harus dikembalikan menjadi TBD atau disetujui PM.
6. **Pemetaan tampilan status bertentangan** (M-01): saat menunggu persetujuan ongkir, pengajuan tampil sebagai "Verifikasi" dan "Dikirim" sekaligus.

Sebagian besar BLOCKER **dapat diperbaiki analis** (B-03, B-04, B-05 bagian teknis). Yang memerlukan PM: B-01, B-02, B-06, dan bagian retensi dari B-05. Daftar ringkas keputusan PM ada di §7 (**14 keputusan**).

---

## 2. Readiness Assessment

| Area | Status | Catatan | Temuan |
|---|---|---|---|
| M01 Identitas & Akses | 🟡 Siap bersyarat | Alur peran ganda dan login email belum jelas | M-09, M-14, M-11 |
| M02 Organisasi & CP | 🔴 Belum siap | Hak CP non-utama TBD; reverifikasi dan CP tunggal keluar belum diatur | B-01, M-07, M-18 |
| M03 Verifikasi & Cross-check | 🟡 Siap bersyarat | Butir cek TBD membuat kriteria tidak terukur; estimasi ongkir saat cross-check tidak tersedia | M-04, M-15 |
| M04 Pengajuan | 🟡 Siap bersyarat | Kuota dan jumlah item terselip jadi keputusan | M-08, M-02 |
| M05 Hibah | 🟡 Siap bersyarat | Status kedaluwarsa makanan dan pembatalan tidak konsisten | B-04 |
| M06 Skor | 🔴 Belum siap untuk implementasi | Nilai U, K, L, P belum ada; snapshot skor belum ditentukan. Struktur sudah bisa didesain | B-06, M-03 |
| M07 Matching | 🟡 Siap bersyarat | Aturan pemenuhan jumlah dan urutan S vs jarak belum ada | M-02, M-04 |
| M08 Pengiriman & Ongkir | 🔴 Belum siap | Lifecycle tidak lengkap; opsi 1 TBD; cadangan "organisasi memesan sendiri" tidak dimodelkan | B-02, B-03, M-12, M-13 |
| M09 Penerimaan & Penyelesaian | 🟡 Siap bersyarat | Bergantung B-03 untuk jalur GAGAL | B-03 |
| M10 Banding | 🟡 Siap bersyarat | Admin tunggal vs BR-16; banding Donatur belum disetujui PM | M-10, M-08 |
| M11 Notifikasi | 🟢 Siap | Penyedia WA masih TBD-14, tidak memblokir desain | m-09 |
| M12 Berkas | 🟡 Siap bersyarat | Hak lihat berkas milik sendiri bertentangan dengan FR-026 | M-06 |
| M13 Audit | 🔴 Belum siap | Hash chain vs hapus data PDP | B-05 |
| M14 Transparansi | 🟢 Siap | Rumus metrik TBD-17 tidak memblokir desain | — |
| M15 Data Master | 🟢 Siap | — | m-13 |
| M16 Privasi Pengguna | 🔴 Belum siap | Hapus akun saat transaksi aktif belum diatur; bergantung B-05 | B-05, M-18 |
| RBAC | 🔴 Belum siap | Kolom CP berisi TBD dan "sementara disamakan" | B-01, M-06, M-11 |
| State machine | 🔴 Belum siap | Lihat B-03, B-04, M-01 | — |
| NFR | 🟡 Siap bersyarat | Target kinerja, ketersediaan, dan backup belum terukur | M-16 |
| Traceability | 🟡 Siap bersyarat | Lihat §6 | T-01 s.d. T-08 |

**Ringkasan kesiapan**: 3 area siap, 10 siap bersyarat, 7 belum siap. **Rekomendasi**: technical design **belum dimulai** sampai B-01 s.d. B-05 selesai. Desain arsitektur umum (pemilihan stack, pembagian modul) dapat dimulai paralel **hanya bila PM mengizinkan**, karena tidak bergantung pada BLOCKER.

---

## 3. BLOCKER Findings

| ID | Lokasi | Masalah | Dampak | Rekomendasi | Keputusan PM? |
|---|---|---|---|---|---|
| **B-01** | §6 RBAC (catatan pembuka, baris "Ubah profil", "Ajukan kebutuhan", "Revisi/batalkan", "Setujui/tolak ongkir"); FR-094, FR-107; TBD-12 | Hak CP non-utama belum diputuskan, tetapi RBAC menyatakan hak itu "sementara disamakan dengan CP utama untuk keperluan desain". Ini menjadikan TBD sebagai keputusan secara tidak langsung. Selain itu, kolom "Daftarkan organisasi" memberi CP hak mendaftarkan organisasi, padahal pendaftar belum menjadi CP. | Otorisasi inti (siapa boleh mengajukan dan menyetujui biaya) tidak dapat dirancang. Bila salah, organisasi dapat terbebani ongkir oleh CP yang tidak berwenang. | PM memutuskan TBD-12. Hapus kalimat "sementara disamakan". Tambahkan peran "Akun tanpa peran / calon CP" untuk pendaftaran organisasi. | **Ya** |
| **B-02** | FR-091, FR-098, §7.1 Ongkir, TBD-01 | Ongkir pada opsi 1 belum diputuskan. FR-091 memakai penanda "ongkir berlaku" tanpa menyebut siapa yang menetapkannya (Donatur? Admin?). Menyerahkannya ke Donatur sama dengan keputusan bisnis. | Status awal Ongkir (TIDAK_BERLAKU vs MENUNGGU_ESTIMASI) tidak dapat ditentukan untuk opsi 1. FR-098 (tawarkan opsi kirim sendiri tanpa ongkir) bergantung pada jawaban ini. | PM memutuskan TBD-01: (a) opsi 1 selalu tanpa ongkir; (b) Donatur boleh menagih dengan persetujuan CP; (c) selalu ada ongkir. Lalu tetapkan siapa yang mengisi penanda. | **Ya** |
| **B-03** | §7.1–7.2 (Ongkir, Pengiriman, Matching), FR-095, FR-098, FR-049, §7.4 | Lifecycle pengiriman dan ongkir tidak lengkap: (1) tidak ada transisi dari MENUNGGU_PERSETUJUAN_ULANG; (2) tidak ada transisi penentu status awal Ongkir (TIDAK_BERLAKU vs MENUNGGU_ESTIMASI); (3) setelah ongkir DITOLAK/KEDALUWARSA, nasib Pengiriman, Matching (tetap DISETUJUI_DONATUR?), Pengajuan, dan Hibah tidak didefinisikan; (4) pergantian metode setelah penolakan (FR-098) tidak punya transisi, dan tidak jelas apakah membuat data Ongkir baru; (5) Pengiriman DIBATALKAN dan GAGAL tidak mengembalikan Pengajuan/Hibah ke TERVERIFIKASI; (6) selisih biaya yang diketahui setelah dikirim tidak punya status; (7) T27 hanya dari DIKIRIM, padahal kurir dapat batal saat DISIAPKAN. | Inti arahan PM-B tidak dapat diimplementasikan dengan aman. Risiko transaksi macet atau barang dikirim tanpa persetujuan biaya. | Analis melengkapi tabel transisi (target ±12 transisi tambahan) dan menambah matriks "status gabungan" Matching–Pengiriman–Ongkir–Pengajuan–Hibah. Butir yang bergantung pada B-02 ditandai. | Tidak (setelah B-02) |
| **B-04** | §7.1–7.2, §7.4, §7.5, FR-040, FR-106 | Celah lifecycle di luar pengiriman: (1) NONAKTIF dan DIHAPUS (Akun Donatur), NONAKTIF (Organisasi), dan DIBATALKAN (Matching) tidak punya transisi; (2) "ditangguhkan" disebut untuk Donatur (T1, FR-040) tetapi tidak ada status DITANGGUHKAN Donatur; (3) efek Organisasi DITANGGUHKAN dan tanda penyalahgunaan terhadap pengajuan/matching/pengiriman aktif tidak diatur; (4) hibah makanan yang lewat batas konsumsi tidak punya status (§7.5 hanya "tidak lagi kandidat"); (5) aturan pembatalan tidak konsisten: §7.4 mengizinkan batal pada PERLU_REVISI dan saat DICOCOKKAN, tetapi T13 hanya DIAJUKAN/TERVERIFIKASI dan T15 hanya TERVERIFIKASI; (6) akun CP tidak punya lifecycle akun, hanya lifecycle keanggotaan; (7) T29 banding "kembali ke status sebelum ditolak / TERVERIFIKASI" ambigu dan tidak memicu hitung skor ulang untuk pengajuan. | State machine tidak dapat diimplementasikan tanpa menebak. | Analis melengkapi transisi dan menyamakan §7.4 dengan §7.2. Butir (3) memerlukan konfirmasi PM tentang efek penangguhan. | Konfirmasi (butir 3) |
| **B-05** | FR-054, FR-073, FR-068, FR-108, §8.4, P2-10, TBD-15 | Audit log append-only dengan rantai hash (FR-073) dan menyimpan nilai lama/baru (FR-105) akan memuat data pribadi (nama, No. WA, alamat). Hak hapus PDP (FR-068) dan "data CP dihapus saat keluar" (P2-10) tidak dapat dijalankan tanpa merusak rantai hash. Durasi retensi juga belum ada (TBD-15). | Desain M13 dan M16 tidak dapat dimulai; risiko ketidakpatuhan PDP atau rantai audit rusak. | Usulan analis: audit hanya menyimpan ID pseudonim dan referensi; nilai pribadi (before/after) disimpan terpisah di penyimpanan yang dapat dihapus/diredaksi tanpa mengubah hash. Saat hapus akun, referensi tetap ada tetapi data pribadi dihapus. PM menetapkan durasi retensi (TBD-15). | **Ya** (retensi); Konfirmasi (pendekatan) |
| **B-06** | FR-029, FR-109, TBD-02, TBD-03 | Rumus S diketahui, tetapi nilai komponen belum: cara menilai K untuk organisasi, nilai 0–100 per tingkat urgensi, satuan dan batas L, periode P. Kriteria penerimaan hanya memakai contoh Figma. | M06 dan urutan kandidat matching (FR-031) tidak dapat diimplementasikan atau diuji. Struktur data skor tetap dapat didesain. | PM memutuskan TBD-02 dan TBD-03. Tambahkan tabel uji (input → S) di SKPL setelah nilai ditetapkan. | **Ya** |

---

## 4. MAJOR Findings

| ID | Lokasi | Masalah | Dampak | Rekomendasi | Keputusan PM? |
|---|---|---|---|---|---|
| **M-01** | §7.3 | Pemetaan tampilan bertentangan: "Verifikasi" mencakup "ongkir menunggu persetujuan", sedangkan "Dikirim" mencakup Pengiriman DISIAPKAN. Saat menunggu persetujuan ongkir, Pengiriman berstatus DISIAPKAN, sehingga satu transaksi masuk ke dua langkah. | Tampilan klien tidak deterministik; CP bisa tidak sadar harus menyetujui biaya. | Usulan: DISIAPKAN dengan ongkir belum disetujui → "Verifikasi" + label "Menunggu persetujuan ongkir"; DISIAPKAN dengan ongkir disetujui/tidak berlaku → "Dikirim". Tambahkan status turunan yang eksplisit. | Konfirmasi |
| **M-02** | FR-031, FR-111, FR-087, §7.2 T28 | (1) Matching 1:1 dengan jumlah: bila hibah 5 paket dan kebutuhan 50 paket, apakah boleh dicocokkan, dan apakah pengajuan menjadi TERSALURKAN walau baru terpenuhi sebagian? (2) "Diurutkan berdasarkan S dan jarak" tanpa aturan kombinasi (S dulu lalu jarak? bobot?). | Pengajuan bisa tertutup padahal kebutuhan belum terpenuhi; urutan kandidat tidak dapat diuji. | PM memilih: (a) hanya boleh match bila jumlah hibah ≥ kebutuhan; (b) boleh sebagian, pengajuan tetap terbuka dengan sisa kebutuhan; (c) boleh sebagian, pengajuan ditutup. Usulan analis untuk urutan: S menurun, lalu jarak menaik; makanan didahulukan oleh FR-032. | **Ya** |
| **M-03** | FR-029, FR-109, FR-035, FR-017 | L berubah seiring waktu, sehingga S berubah. SKPL tidak menetapkan nilai S mana yang ditampilkan ke Donatur dan CP (saat match atau terkini). | Donatur bisa melihat skor berbeda dari yang dipakai Admin saat matching; sulit diaudit. | Simpan snapshot S saat match dibuat; kartu Donatur menampilkan snapshot. CP melihat nilai terkini. | Konfirmasi |
| **M-04** | FR-103 | Panel cross-check meminta "perkiraan beban ongkir bila metode opsi 2", padahal menurut P1-06 estimasi ongkir baru didapat setelah Donatur setuju. | Kriteria tidak dapat dipenuhi; Admin bisa salah menganggap ada estimasi resmi. | Ganti dengan "jarak dan indikasi beban ongkir (tanpa nilai resmi)" atau hapus. | Tidak |
| **M-05** | FR-036, FR-041, §8.2, TBD-21 | Opsi 1: Donatur menerima kontak CP, tetapi SKPL tidak menyatakan apakah CP menerima kontak Donatur untuk koordinasi pengantaran. Bersama TBD-21, anonimitas Donatur (BR-08) pada opsi 1 belum terdefinisi. | Koordinasi opsi 1 bisa macet; atau sebaliknya data Donatur anonim terbuka tanpa dasar. | PM memutuskan: (a) CP tidak menerima kontak Donatur, koordinasi satu arah dari Donatur; (b) CP menerima nama tampilan + No. WA Donatur setelah Donatur setuju; (c) lewat Admin. Usulan analis: (a). | **Ya** |
| **M-06** | §6 baris "Lihat berkas sensitif" vs FR-026 | RBAC mengizinkan Donatur/CP melihat berkas miliknya, sedangkan FR-026 menyatakan berkas sensitif hanya ditampilkan kepada Admin. | Kontradiksi langsung; desain akses berkas tidak dapat ditetapkan. | Usulan: pemilik dapat melihat berkas yang ia unggah (hak akses PDP) melalui URL aman yang sama; ubah FR-026 menjadi "hanya Admin dan pemilik berkas". | Konfirmasi |
| **M-07** | FR-088, T4, T6 ("usulan") | (1) Reverifikasi organisasi saat data inti berubah ditulis sebagai kebutuhan, padahal berstatus INFERRED/usulan, dan efeknya terhadap pengajuan/matching aktif tidak diatur. (2) Syarat "minimal 1 CP terverifikasi" untuk verifikasi organisasi juga masih "usulan" di baseline. | Keputusan yang belum disetujui masuk ke state machine. Organisasi bisa terkunci di tengah pengiriman. | PM memutuskan kedua butir. Usulan analis: (1) perubahan alamat saat ada pengiriman aktif ditahan sampai transaksi selesai; (2) setuju syarat minimal 1 CP. | **Ya** |
| **M-08** | FR-018, FR-087, FR-071, FR-050, FR-041, FR-008, T13/T15 | **TBD/P2 yang terselip menjadi keputusan**: FR-018 "revisi tidak memakan kuota" (TBD-04 masih terbuka); FR-087 "v0.1 satu item" (TBD-23); FR-071 "riwayat publik tidak berlaku" (DL-19/Q-041 tidak pernah diputuskan PM); FR-050 memberi Donatur hak banding (Q-020 belum diputuskan); FR-041 "organisasi melihat nama tampilan anonim" (TBD-21); FR-008 "cek usia lewat pernyataan" (usulan); T13/T15 menetapkan aturan pembatalan padahal P2-05 masih perlu konfirmasi. | Melanggar aturan PM bahwa TBD tidak boleh menjadi keputusan tanpa persetujuan. | Kembalikan semua butir ini menjadi TBD eksplisit di §13, atau PM menyetujuinya satu per satu (§7 butir 10). | **Ya** |
| **M-09** | FR-002, FR-003, §8.1 (Akun 1:0..1 Donatur, 1:0..1 CP), P2-02 | Satu orang boleh menjadi CP dan Donatur (P2-02), tetapi tidak dijelaskan apakah itu satu akun dengan dua peran atau dua akun; bagaimana memilih peran saat registrasi; dan "arahkan ke beranda sesuai peran" untuk akun berperan ganda. | Desain autentikasi dan sesi bercabang; BR-17 lebih mudah ditegakkan bila satu akun. | Usulan: satu akun, peran ditambahkan (Donatur dan/atau CP), dengan pemilih peran aktif di klien. | Konfirmasi |
| **M-10** | BR-16, FR-074, FR-050 (SLA ≤ 24 jam), P1-15 | BR-16 butuh minimal dua Admin aktif. Bila hanya satu Admin, banding "ditandai perlu peninjau lain" dan SLA 24 jam pasti terlewati. | Konflik aturan saat uji coba dengan sedikit Admin. | PM menetapkan jumlah minimal Admin aktif di uji coba (usulan: ≥ 2), atau pengecualian tercatat bila hanya satu. | **Ya** |
| **M-11** | FR-011, §6 "Kelola akun Admin", P1-15 | Satu peran Admin dan "Admin dapat mengelola akun Admin" berarti setiap Admin dapat membuat Admin baru (eskalasi hak). Belum ada aturan bahwa Admin tidak boleh sekaligus Donatur/CP (konflik kepentingan dalam verifikasi dan matching). | Risiko amanah dan keamanan. | Usulan: pembuatan Admin hanya melalui proses di luar aplikasi (bootstrap) atau persetujuan dua Admin; akun Admin terpisah dari akun Donatur/CP; Admin tidak memverifikasi/mencocokkan objek yang terkait dengannya. | **Ya** |
| **M-12** | FR-045 vs FR-095, FR-096 | Ongkir aktual dicatat di dua tempat: oleh Donatur/Admin (FR-095) dan oleh CP saat konfirmasi (FR-045). Siapa yang memperbarui "status bayar" (FR-096) tidak disebut. | Sumber kebenaran ganda; sengketa nilai ongkir tidak dapat diselesaikan. | Usulan: pengirim/Admin mencatat ongkir aktual; CP mengonfirmasi nilai yang ia bayar; selisih ditandai untuk Admin. Status bayar diperbarui CP. | Konfirmasi |
| **M-13** | P1-07 vs §4.8, §7 | Cadangan yang disetujui PM (organisasi memesan kurir sendiri dengan bantuan Admin) tidak punya FR, peran, maupun transisi. | Keputusan PM tidak tercermin. | Analis menambah FR dan transisi: metode opsi 2 dengan "pemesan: organisasi", CP mencatat jasa kirim dan resi. | Tidak |
| **M-14** | FR-002, FR-003, P1-16 | Email opsional dan tidak diverifikasi, tetapi dapat dipakai sebagai identitas login. | Risiko pengambilalihan akun bila email salah ketik atau milik orang lain. | Usulan: login hanya dengan No. WA; atau email diverifikasi sebelum dapat dipakai login. | Konfirmasi |
| **M-15** | §4 (kolom kriteria penerimaan) | **18 FR tanpa kriteria penerimaan** ("—"), termasuk 5 Must: FR-023, FR-042, FR-102, FR-113, FR-114. FR lain hanya merujuk ("Lihat …") atau TBD: FR-001, FR-006, FR-013, FR-017, FR-019, FR-038, FR-051, FR-052, FR-063. Kriteria tidak terukur: FR-089 ("nama mirip" tanpa ambang), FR-025 ("umur antrean"), FR-048 ("mengingatkan"), FR-032 (prioritas tanpa aturan), FR-103 (butir cek TBD-08). | FR tidak dapat diuji; technical design tidak punya acuan verifikasi. | Analis menulis kriteria terukur (format Diberikan–Ketika–Maka) untuk semua Must dan Should; Could boleh menyusul. | Tidak |
| **M-16** | §11 NFR-007, 011, 012, 014, 017 | Target tidak terukur atau ditunda ke desain teknis: ukuran agregasi minimum, definisi "jaringan seluler", waktu respons API, uptime, RPO/RTO backup. | Technical design tidak punya batas kinerja dan ketersediaan. | Analis mengusulkan angka (mis. p95 API, uptime uji coba, RPO/RTO, k-anonimitas minimum) di awal technical design; PM menyetujui. | Konfirmasi |
| **M-17** | §5 kolom "Alur rinci" | Use case merujuk T01C §8, yang merupakan dokumen analisis dengan langkah "PROPOSED" yang tidak semuanya masuk SKPL (mis. organisasi duplikat "diarahkan bergabung sebagai CP tambahan"). | SKPL tidak berdiri sendiri; pembaca bisa menerapkan langkah yang belum disetujui. | Pindahkan alur utama dan alternatif ke SKPL; buang langkah yang tidak disetujui. | Tidak |
| **M-18** | FR-068, FR-108, §7 | Hapus akun Donatur saat ada hibah/matching/pengiriman aktif tidak diatur. CP utama wajib menunjuk pengganti, tetapi bila ia **satu-satunya** CP, nasib organisasi tidak diatur. | Transaksi menggantung; organisasi tanpa CP. | PM memilih: (a) tolak hapus akun sampai transaksi aktif selesai/dibatalkan; (b) batalkan otomatis transaksi aktif. Untuk CP tunggal: organisasi menjadi NONAKTIF. Usulan analis: (a) dan NONAKTIF. | **Ya** |

---

## 5. MINOR Findings

| ID | Lokasi | Masalah | Rekomendasi | Keputusan PM? |
|---|---|---|---|---|
| m-01 | §4 | Redundansi: FR-006/FR-100, FR-001/FR-080–085, FR-023/FR-090, FR-043/FR-097, FR-033/FR-098 (sebagian), FR-057/FR-067 | Tandai FR yang "diubah/digantikan" sebagai alias, dengan satu FR pemilik kriteria | Tidak |
| m-02 | §4.4, §4.12 | Satu baris memuat dua ID (FR-087 / FR-012); satu judul memuat dua modul (M12, M13) | Pisahkan | Tidak |
| m-03 | §1.5 | Konvensi menyebut ID baru NFR-025, BR-12, UC, TBD, tetapi tidak menyebut FR-107 s.d. FR-115 yang lahir di SKPL tanpa jejak di T01C | Tambahkan ke konvensi dan beri catatan asal | Tidak |
| m-04 | §3.2 BR-07, FR-050 | Pengecualian kuota lewat banding "Kebutuhan mendesak", tetapi jenis banding itu tidak tercantum di FR-050 | Tambahkan jenis banding | Tidak |
| m-05 | §7, §8.1 | Penamaan tidak konsisten: "Akun Donatur" (lifecycle) vs "Profil Donatur – status verifikasi" (data); "Lolos" (FR-027) vs TERVERIFIKASI; "Admin" vs "Kurator" | Satu istilah per konsep di glosarium | Tidak |
| m-06 | §8.1 Hibah, FR-092 | Lokasi jemput Donatur (sering alamat rumah) dinilai "rendah–sedang" dan dibagikan ke kurir pada opsi 2 tanpa disebut di aturan pembukaan data | Naikkan sensitivitas; tambahkan baris visibilitas "lokasi jemput Donatur" | Konfirmasi |
| m-07 | §8.2 | Kartu anonim (kategori + kecamatan) dapat mengidentifikasi organisasi di kecamatan yang hanya punya satu organisasi sejenis | Catat sebagai risiko; pertimbangkan wilayah lebih luas bila jumlah organisasi kecil | Konfirmasi |
| m-08 | §9.2 | LOGIN_FAILED_LOCKED tidak punya FR; event dalam bahasa Inggris sedangkan status dalam bahasa Indonesia | Tambahkan ke FR-061/NFR-028; tetapkan konvensi penamaan | Tidak |
| m-09 | §9.1, FR-053 | Pesan WhatsApp memuat data (barang, nilai ongkir) yang dikirim ke pihak ketiga | Sebutkan di teks consent PDP | Tidak |
| m-10 | FR-063 | Satu FR memuat tiga kebutuhan (referensi kecamatan, lokasi perangkat, geocoding) | Pecah agar dapat diuji terpisah | Tidak |
| m-11 | §13 | Item TBD tidak punya pemilik dan target tanggal | Tambahkan kolom pemilik dan tenggat | Tidak |
| m-12 | §7.1 | Format tabel (judul "Status " berspasi, baris kosong ganda) | Rapikan | Tidak |

---

## 6. Traceability Issues

| ID | Masalah | Lokasi | Rekomendasi |
|---|---|---|---|
| T-01 | FR-042 (tanpa peringkat Donatur) dipetakan ke UC-23 (dasbor), padahal kaitannya lemah | §12 | Petakan ke UC-12 dan NFR privasi saja |
| T-02 | FR-007 tidak punya use case (wajar karena digantikan), tetapi masih tampil berstatus "Diubah/diganti" di matriks tanpa rujukan pengganti | §12 | Tambahkan kolom "Digantikan oleh: FR-089" |
| T-03 | FR-107 s.d. FR-115 tidak tertelusur ke T01C maupun sumber asli; dasarnya hanya keputusan PM atau inferensi | §4, §12 | Tambahkan asal ("dipecah dari FR-0xx" / "turunan P1-xx") |
| T-04 | Tidak ada matriks BR → FR, sehingga sulit memastikan setiap aturan bisnis punya FR penegak dan kasus uji (mis. BR-13 hanya di FR-095; BR-17 di FR-031 dan aturan RBAC) | §3.2, §12 | Tambahkan matriks BR → FR → transisi |
| T-05 | Tidak ada matriks keputusan PM → FR; beberapa keputusan tidak punya FR (P1-07 cadangan, lihat M-13) | §3.1 | Tambahkan matriks P1/P2 → FR |
| T-06 | NFR tidak dipetakan ke FR/modul | §11 | Tambahkan kolom modul terdampak |
| T-07 | Kolom "Dasar" berisi "F" tanpa ID frame pada beberapa FR (FR-015, FR-021, FR-052, FR-055) | §4 | Lengkapi ID frame Figma atau sumber |
| T-08 | 10 layar baru (§10.1) belum punya ID layar, sehingga FR baru tidak dapat dipetakan ke UI | §10.1 | Beri ID layar sementara (SC-N01 dst.) untuk dipakai desainer |

**Hasil pemeriksaan keterlacakan yang lolos**: semua FR-001 s.d. FR-115 muncul di §4 atau §14; FR-022 dan FR-047 tercatat dikeluarkan; setiap FR aktif punya modul; 112 dari 113 FR aktif punya use case atau ditandai lintas use case; setiap TBD yang dirujuk punya definisi di §13.

**Pemeriksaan keputusan PM**: semua P1-01 s.d. P1-17 dan P2-01 s.d. P2-10 tercantum di §3.1. Yang **belum tercermin penuh**: P1-07 cadangan (M-13), P1-03 "KTP hanya bila indikasi masalah" (kriteria "indikasi" tidak didefinisikan; masuk M-15), P2-05 (aturan pembatalan masih usulan, tetapi sudah dipakai di T13/T15; M-08).

---

## 7. PM Decision Sheet

Kolom **Pilihan PM** dan **Catatan PM** dikosongkan untuk Anda isi.

| No | ID | Pertanyaan ringkas | Opsi | Usulan analis | Pilihan PM | Catatan PM |
|---|---|---|---|---|---|---|
| 1 | B-01 / TBD-12 | Apa saja hak CP non-utama? | (a) sama dengan CP utama; (b) boleh mengajukan dan konfirmasi terima, tetapi tidak menyetujui ongkir dan tidak mengubah profil; (c) hanya melihat | — (aturan bisnis) | | |
| 2 | B-02 / TBD-01 | Apakah ada ongkir pada opsi 1 (Donatur kirim sendiri)? | (a) tidak pernah; (b) boleh, dengan persetujuan CP; (c) selalu | — (aturan bisnis) | | |
| 3 | B-05 / TBD-15 | Berapa lama KTP, bukti, dan audit log disimpan? Setujukah audit hanya menyimpan ID pseudonim, dengan data pribadi di tempat yang dapat dihapus? | Durasi per jenis data; setuju/tidak pendekatan | Setuju pendekatan; durasi oleh PM | | |
| 4 | B-06 / TBD-02 | Bagaimana K dinilai untuk organisasi? | (a) Admin menilai per pengajuan dengan alasan; (b) dari komposisi kelompok yang dilayani; (c) K dihapus | (a) | | |
| 5 | B-06 / TBD-03 | Nilai 0–100 untuk Mendesak/Minggu ini/Reguler; satuan dan batas L; periode P | Angka | — | | |
| 6 | M-02 | Bolehkah hibah memenuhi kebutuhan sebagian, dan apakah pengajuan tetap terbuka? | (a) hanya bila jumlah cukup; (b) sebagian, pengajuan tetap terbuka; (c) sebagian, pengajuan ditutup | (b) | | |
| 7 | M-05 / TBD-21 | Pada opsi 1, apakah CP menerima kontak Donatur? Apa yang dilihat organisasi tentang Donatur anonim? | (a) tidak, koordinasi dari Donatur; (b) nama tampilan + No. WA; (c) lewat Admin | (a) | | |
| 8 | M-07 | Perubahan data inti organisasi saat transaksi aktif; syarat minimal 1 CP terverifikasi untuk verifikasi organisasi | Setuju/tidak usulan | Tahan perubahan alamat sampai transaksi selesai; setuju syarat 1 CP | | |
| 9 | M-18 | Hapus akun saat transaksi aktif; CP tunggal keluar | (a) tolak hapus sampai selesai; (b) batalkan otomatis | (a); organisasi menjadi NONAKTIF bila tanpa CP | | |
| 10 | M-08 | Setujui atau kembalikan ke TBD: revisi tidak memakan kuota; satu item per pengajuan; tidak ada riwayat publik Donatur; Donatur boleh banding; organisasi melihat nama anonim Donatur; cek usia lewat pernyataan; aturan pembatalan §7.4 | Setuju per butir / jadikan TBD | Setujui semua kecuali bila ada keberatan | | |
| 11 | M-10 | Berapa minimal Admin aktif saat uji coba? | Angka | ≥ 2 | | |
| 12 | M-11 | Siapa yang boleh membuat akun Admin? Bolehkah Admin juga menjadi Donatur/CP? | (a) bootstrap di luar aplikasi; (b) persetujuan dua Admin; Admin terpisah dari Donatur/CP ya/tidak | (a) + akun Admin terpisah | | |
| 13 | TBD-04, TBD-05, TBD-06 | Nilai kuota, batas waktu (Donatur, ongkir, konfirmasi terima), toleransi selisih ongkir | Angka | Kuota Figma: 2 aktif/bulan; Donatur S2: 3×24 jam | | |
| 14 | Konfirmasi | Setujui usulan analis untuk M-01, M-03, M-06, M-09, M-12, M-14, M-16, m-06, m-07 | Setuju semua / per butir | Setuju semua | | |

TBD lain di SKPL §13 (TBD-07 s.d. TBD-11, TBD-13, TBD-14, TBD-16 s.d. TBD-20, TBD-22 s.d. TBD-25) **tidak memblokir** technical design dan dapat dijawab selama desain teknis.

---

## 8. Rekomendasi Urutan Penyelesaian

| Tahap | Pekerjaan | Pelaksana | Menyelesaikan |
|---|---|---|---|
| 1 | PM menjawab keputusan No. 1–3 dan 10 di §7 | PM | B-01, B-02, B-05, M-08 |
| 2 | Analis melengkapi state machine: pengiriman, ongkir, persetujuan ulang, pergantian metode, pembatalan, GAGAL, penangguhan, makanan kedaluwarsa, akun CP; menyamakan §7.4 dengan §7.2; memperbaiki pemetaan tampilan | Analis | B-03, B-04, M-01, M-13 |
| 3 | PM menjawab No. 4–9 dan 11–14 | PM | B-06, M-02, M-05, M-07, M-10, M-11, M-18, konfirmasi |
| 4 | Analis memperbaiki RBAC, FR-026, model peran ganda, sumber ongkir aktual, login email; menulis kriteria penerimaan terukur; memindahkan alur use case ke SKPL | Analis | M-04, M-06, M-09, M-12, M-14, M-15, M-17 |
| 5 | Analis menambah matriks BR → FR, keputusan → FR, NFR → modul; usulan target NFR; perbaikan MINOR | Analis | M-16, T-01 s.d. T-08, m-01 s.d. m-12 |
| 6 | Terbitkan SKPL v0.2 dan audit ulang singkat (hanya temuan yang ditutup) | Analis | — |
| 7 | PM mengesahkan SKPL v0.2 → mulai technical design | PM | — |

Tahap 1 dan 2 dapat berjalan bersamaan untuk butir yang tidak bergantung pada B-02.

---

*Audit selesai. SKPL v0.1 tidak diubah, tidak ada kode, skema basis data, atau kontrak API yang dibuat, dan Figma tidak disentuh. Menunggu keputusan PM.*
