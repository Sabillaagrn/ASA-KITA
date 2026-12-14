# Task 04 — Register Keputusan Teknis, Keputusan PM, dan Isu

| Item | Nilai |
|---|---|
| Versi | 0.1 |
| Status semua TD | **Diusulkan**. Berlaku setelah PM menyetujui Task 04 |
| Prinsip | Keputusan teknis tidak mengubah kebutuhan bisnis. Bila rancangan memerlukan aturan yang belum ada di SKPL, aturan itu dicatat sebagai PD (perlu persetujuan PM) dan, bila disetujui, diusulkan sebagai revisi SKPL |

---

## 1. Keputusan teknis (TD)

| ID | Keputusan | Alasan | Konsekuensi / trade-off | Alternatif yang ditolak |
|---|---|---|---|---|
| TD-01 | TypeScript di Node.js LTS | Masuk opsi proposal (Node.js); satu bahasa dengan PWA; tipe statis | Tim perlu disiplin tipe; performa CPU-bound terbatas (tidak relevan di MVP) | PHP/Laravel (juga opsi proposal; valid, tetapi berbeda bahasa dengan frontend) |
| TD-02 | NestJS di atas Express | Modul, DI, guard, pipe validasi; tetap Express | Kurva belajar dekorator | Express polos (struktur dan otorisasi harus dibangun sendiri) |
| TD-03 | PostgreSQL 16 | `numeric`, row lock, partial unique, `jsonb`, trigger | Butuh DBA dasar | MySQL (partial index terbatas) |
| TD-04 | Kysely + migrasi SQL eksplisit | Kontrol SQL untuk lock/trigger/partial index | Lebih banyak SQL manual | Prisma/TypeORM (abstraksi menyulitkan lock & partial index) |
| TD-05 | `decimal.js` + `numeric` | Determinisme skor (A6, NFR-029) | Sedikit lebih lambat dari float | Float (hasil tidak tepat) |
| TD-06 | pg-boss untuk job | Tanpa Redis; transaksional | Beban di DB; cukup untuk MVP | BullMQ + Redis |
| TD-07 | Object storage S3 + envelope encryption untuk dokumen identitas | URL sementara, crypto-shredding | Unggah KTP lewat backend (lebih berat) | Simpan berkas di DB |
| TD-08 | KMS cloud | Kunci tidak di kode/DB | Ketergantungan penyedia | Kunci di env var |
| TD-09 | Token sesi opaque di DB | Pencabutan & perubahan izin langsung berlaku | Satu query sesi per permintaan | JWT berumur panjang |
| TD-10 | Outbox + adapter notifikasi | Tidak ada notifikasi hilang/ganda; ganti penyedia mudah | Latensi kirim ±detik | Kirim langsung di request |
| TD-11 | Container di region Jakarta, layanan terkelola | Latensi, data di Indonesia | Biaya cloud; penyedia belum dipilih (PD-05) | Server VPS manual |
| TD-12 | Relasi polimorfik (`subject_type`+`subject_id`) untuk checklist, keputusan, flag, hold | Satu mekanisme untuk 7 jenis subjek | Tanpa FK DB; dijaga service & uji | Tabel terpisah per subjek |
| TD-13 | `pg_trgm` untuk kemiripan nama organisasi (FR-089) | Tersedia di PostgreSQL | Ambang 0,85 perlu dikalibrasi dengan contoh SKPL | Layanan pencarian eksternal |
| TD-14 | Pengiriman notifikasi at-least-once + dedup per `outbox_event_id` | Keandalan | Pesan WA dapat terkirim ganda pada kegagalan langka; dedup mengurangi | Exactly-once (tidak realistis) |
| TD-15 | Audit diserialkan dengan advisory lock; `change_hash` memakai HMAC berkunci | Rantai hash konsisten; hash isi tidak dapat ditebak | Throughput audit terbatas (cukup MVP) | Rantai per partisi |
| TD-16 | Masa sesi: Donatur/CP idle 30 hari, absolut 90 hari; Admin idle 30 menit, absolut 12 jam | Pengguna literasi rendah tidak sering login; Admin berisiko tinggi | Asumsi, dapat dikonfigurasi | Sama untuk semua |
| TD-17 | Cookie HttpOnly + anti-CSRF untuk PWA | Token tidak terbaca JS | Perlu CSRF token | Token di localStorage |
| TD-18 | Alih CP Utama memerlukan OTP step-up CP Utama | Pengalihan kepemilikan organisasi | Satu langkah tambahan | Tanpa step-up |
| TD-19 | Rate limit di tabel PostgreSQL | Tanpa Redis | Kurang efisien pada beban tinggi | Redis |
| TD-20 | UUIDv7 sebagai PK | Urut waktu (index efisien), tidak dapat ditebak berurutan | 16 byte | bigint berurutan (mudah dienumerasi) |
| TD-21 | Bootstrap Admin via CLI, 2 Admin, lalu terkunci; break-glass di luar aplikasi | Tidak ada pintu belakang HTTP; aturan dua Admin dapat berjalan | Perlu prosedur operasional (PD-03) | Endpoint setup pertama kali |
| TD-22 | Presenter per audiens (Admin/Donor/CP/Public) tanpa mapping otomatis | Mencegah kebocoran data Donatur | Lebih banyak kode DTO | Serialisasi entitas dengan field filter |
| TD-23 | Akun dihapus = tombstone tanpa PII, bukan hard delete | Menjaga FK catatan penyaluran tanpa data pribadi | Baris kosong tetap ada | Hard delete berantai (merusak catatan penyaluran) |
| TD-24 | Notifikasi dalam aplikasi dihapus 180 hari setelah dibaca | Minimisasi data | Asumsi, dapat dikonfigurasi | Simpan selamanya |
| TD-25 | No. WA CP lain hanya terlihat oleh CP Utama, bukan oleh CP Operasional | Minimisasi; SKPL tidak mengatur | CP Operasional berkoordinasi lewat CP Utama | Semua CP saling melihat |
| TD-26 | Perubahan field inti hibah TERVERIFIKASI → kembali DIAJUKAN | Data yang diverifikasi berubah | Donatur menunggu verifikasi ulang (PD-07) | Tanpa verifikasi ulang |
| TD-27 | Versi konfigurasi diaktifkan Admin berbeda dari pembuat | Mencegah perubahan skor sepihak | Perlu 2 Admin `KELOLA_KONFIGURASI` (PD-08) | Satu Admin |
| TD-28 | Log aplikasi 30 hari, teredaksi | Diagnosis tanpa menumpuk PII | Investigasi > 30 hari memakai audit | Log tanpa batas |
| TD-29 | Retensi backup 35 hari + `erasure_ledger` untuk replay penghapusan setelah restore | Penghapusan tetap efektif setelah pemulihan | Data terhapus masih ada di backup ≤ 35 hari (dinyatakan di kebijakan privasi) | Backup tanpa batas |
| TD-30 | Alokasi dan persetujuan donasi tidak dibuat sebagai objek terpisah; memakai `matches.qty_allocated` dan T-MAT-02 | Satu alokasi aktif per hibah/pengajuan; mengurangi status yang bisa bertentangan | Bila kelak satu hibah dibagi ke banyak pengajuan sekaligus, perlu objek Alokasi | Tabel `allocations` terpisah |

## 2. Keputusan yang membutuhkan persetujuan PM (PD)

| ID | Pertanyaan | Rekomendasi | Dampak bila tidak diputuskan | Ubah SKPL? | Blokir implementasi? |
|---|---|---|---|---|---|
| PD-01 | Metode 1 dengan kurir pihak ketiga "tanpa ongkir bagi organisasi": cukup pernyataan Donatur + hak CP menolak bayar & melapor (FR-134), atau selalu buat penawaran (Rp0) untuk dikonfirmasi CP? | Opsi pertama (pernyataan + pemberitahuan + laporan) | Tetap memakai rekomendasi | Opsi 1: klarifikasi FR-091; opsi 2: revisi FR-091 & T-SHP-02a | Tidak |
| PD-02 | OTP step-up wajib untuk login Admin dan tindakan berisiko tinggi | Setuju | Risiko pengambilalihan akun Admin lebih tinggi | Tambah NFR keamanan | Tidak (dapat dinyalakan lewat konfigurasi) |
| PD-03 | Prosedur bootstrap 2 Admin via CLI + break-glass oleh dua operator infrastruktur; rekomendasi 3 Admin aktif | Setuju | Tata kelola Admin tidak dapat dimulai dengan aman | Melengkapi RD-14 | **Ya, sebelum produksi** |
| PD-04 | Penyedia WhatsApp & anggaran (RD-12) | Pilih penyedia resmi WhatsApp Business Platform yang mendukung template OTP | OTP/notifikasi nyata tidak dapat dibangun | Tidak | **Ya, sebagian** (integrasi WA) |
| PD-05 | Penyedia cloud & region (Jakarta) untuk DB, storage, KMS | Region Jakarta penyedia besar dengan DB terkelola & KMS | Deployment staging/produksi tertunda | Tidak | **Ya, deployment** |
| PD-06 | OTP 6 digit untuk Admin & reset sandi (registrasi tetap 4 digit sesuai Figma) | Setuju | Risiko tebak sedikit lebih tinggi | Ubah FR-061 sebagian | Tidak |
| PD-07 | Perubahan field inti hibah TERVERIFIKASI memerlukan verifikasi ulang (TD-26) | Setuju | Tidak jelas apakah hibah yang diubah tetap terverifikasi | Klarifikasi FR-024 | Tidak |
| PD-08 | Aktivasi versi konfigurasi skor oleh Admin kedua (TD-27) | Setuju | Satu Admin dapat mengubah peringkat sepihak | Klarifikasi FR-060 | Tidak |
| PD-09 | Titik mulai retensi KTP untuk keputusan DITOLAK = setelah jendela banding 30 hari / banding diputus | Setuju (sambil menunggu validasi hukum RD-10) | KTP bisa terhapus sebelum banding diputus | Klarifikasi §9.4 | Tidak |
| PD-10 | Bila barang diterima kurang dari alokasi saat SELESAI: pengajuan bertambah sejumlah diterima; hibah berkurang sejumlah alokasi; selisih dicatat sebagai laporan kendala | Setuju | Jumlah sisa hibah/pengajuan bisa tidak akurat | Klarifikasi FR-123 | Tidak |
| PD-11 | Anggaran uji penetrasi eksternal sebelum uji coba publik | Setuju | Celah keamanan baru diketahui setelah peluncuran | Tidak | Tidak (wajib sebelum publik) |

Keputusan residual SKPL yang masih terbuka (RD-01..RD-23) tetap berlaku. Rancangan ini menyimpan semuanya sebagai konfigurasi berlabel asumsi. Yang memengaruhi implementasi: **RD-11** (pemesanan kurir, dikunci feature flag), **RD-12** (= PD-04), **RD-10/RD-13** (validasi hukum sebelum produksi), **RD-14** (= PD-03).

## 3. Isu teknis (TI)

| ID | Isu | Dampak | Penanganan / rekomendasi | Status |
|---|---|---|---|---|
| TI-01 | OTP 4 digit (FR-061) lemah untuk akun Admin | Keamanan | PD-06 | Menunggu PM |
| TI-02 | SKPL tidak mengatur siapa yang melihat No. WA CP lain dalam organisasi | Privasi | TD-25 (hanya CP Utama) | Dirancang, perlu konfirmasi bila PM berbeda pendapat |
| TI-03 | FR-024 tidak menyebut verifikasi ulang setelah hibah TERVERIFIKASI diubah | Integritas data | PD-07 | Menunggu PM |
| TI-04 | FR-060 tidak menyebut empat mata untuk konfigurasi | Tata kelola | PD-08 | Menunggu PM |
| TI-05 | Titik mulai retensi KTP saat DITOLAK bertabrakan dengan jendela banding | Hukum/operasional | PD-09 | Menunggu PM |
| TI-06 | Penerimaan kurang dari alokasi tidak diatur pengaruhnya ke sisa hibah | Akurasi data | PD-10 | Menunggu PM |
| TI-07 | Penyedia geocoding/peta tidak ditentukan | Koordinat & kecamatan | Pin peta dari klien + tabel kecamatan; penyedia peta frontend tetap perlu dipilih | Terbuka (frontend) |
| TI-08 | Risiko bias skor (K dapat digelembungkan; organisasi kecil kurang terdata) | Keadilan | Verifikasi r, kalibrasi beralasan, KPI distribusi bulanan, perubahan bobot hanya via versi | Dimitigasi, risiko residual |
| TI-09 | Foto bukti dari Donatur dapat memuat data pribadinya | Privasi | Peringatan unggah + pemeriksaan Admin (FR-048) | Risiko residual |
| TI-10 | Tangkapan layar dokumen oleh Admin tidak dapat dicegah | Privasi | Watermark pseudonim + audit; kebijakan internal | Risiko residual |
| TI-11 | Kolusi dua Admin tidak dapat dicegah teknis | Tata kelola | Laporan bulanan perubahan izin & akses identitas ke PM | Proses, perlu PM |
| TI-12 | Re-identifikasi dari pola transaksi setelah akun dihapus | Privasi | Tanpa atribut pribadi pada transaksi; akses terbatas; ambang agregat 5 | Risiko residual |

## 4. Hal yang tidak dapat dirancang karena informasi tidak tersedia

1. Adapter WhatsApp nyata: penyedia, harga, format template (PD-04).
2. Alur pemesanan kurir otomatis: SKPL & A9 tidak memasukkan integrasi; dukungan bayar oleh penerima belum divalidasi (RD-11).
3. Ukuran infrastruktur dan biaya: penyedia cloud belum dipilih (PD-05).
4. Nilai retensi final: menunggu penasihat hukum (RD-10).
5. Penyedia peta untuk PWA: keputusan frontend (TI-07).
