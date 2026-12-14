# Task 04 — Desain Keamanan, Autentikasi, dan RBAC

| Item | Nilai |
|---|---|
| Versi | 0.1 (rancangan) |
| Dasar | SKPL v0.2 §6 (RBAC), §9.3–9.4, §10.2–10.3, BR-20, BR-24, BR-26–BR-29, NFR-001..006, NFR-027..034 |
| Catatan hukum | Angka retensi di SKPL §9.4 adalah **asumsi konfigurasi (RD-10) yang belum divalidasi hukum**. Rancangan ini **tidak** menyatakan kepatuhan UU PDP sudah terjamin |

---

## 1. Model ancaman ringkas

| Ancaman | Pelaku | Kontrol utama |
|---|---|---|
| CP mengetahui identitas/kontak Donatur | CP | Proyeksi `CpView`, uji kontrak, template notifikasi per audiens (§5) |
| CP Operasional bertindak melebihi izin | CP | Policy per permintaan, izin di DB, enum tanpa hak eksklusif (§4) |
| Admin membuka KTP/identitas tanpa keperluan | Admin | Izin khusus, tujuan wajib, URL 5 menit, watermark, audit (§5–7) |
| Eskalasi hak Admin | Admin | Dua Admin, larangan memberi izin ke diri sendiri, bootstrap terkunci (§6) |
| Pengambilalihan akun | Eksternal | OTP WA, Argon2id, lockout, rate limit, sesi dapat dicabut (§2) |
| Tebakan OTP | Eksternal | 5 percobaan, 15 menit kunci, rate limit per nomor & IP |
| Enumerasi akun | Eksternal | Respons seragam pada reset sandi; 404 untuk objek tak berhak |
| Kebocoran lewat log/audit | Internal | Audit pseudonim; logger dengan redaksi otomatis (§7) |
| Kebocoran storage | Eksternal | Bucket privat, envelope encryption, URL sementara (§5) |
| Manipulasi skor | CP | Komponen skor hanya untuk Admin; kalibrasi Admin; snapshot immutable |
| Perubahan audit | Internal | Append-only, trigger, hash chain, checkpoint (§7) |

## 2. Autentikasi

### 2.1 Registrasi & OTP (FR-002, FR-061)
- No. WA dinormalisasi E.164 (+62…). Disimpan `phone_enc` (AES-256-GCM) dan `phone_hmac` (HMAC-SHA256, kunci terpisah) untuk pencarian.
- OTP 4 digit sesuai Figma/SKPL, dibuat dengan CSPRNG, disimpan sebagai HMAC, berlaku 5 menit (TO-10), maksimal 5 percobaan per tantangan, kirim ulang ≥ 45 detik, maksimal 5 tantangan per nomor per jam dan 20 per IP per jam.
- Risiko: 4 digit = 1/10.000 per tebakan; dengan 5 percobaan peluang tebak per tantangan 0,05%. Dapat diterima bersama rate limit, tetapi **disarankan 6 digit** untuk OTP Admin dan reset sandi (PD-06).

### 2.2 Login (FR-003, FR-137)
- Login hanya No. WA + sandi (RD-15). Sandi: Argon2id (m=64 MiB, t=3, p=1, dikalibrasi saat implementasi), minimal 8 karakter, ditolak bila ada di daftar sandi umum.
- 5 kegagalan berturut-turut → TERKUNCI_SEMENTARA 15 menit (T-ACC-03). Pesan gagal seragam ("No. WA atau kata sandi salah").
- **Admin**: setelah sandi benar wajib OTP *step-up* (PD-02, rekomendasi kuat) dan step-up ulang untuk tindakan berisiko tinggi (legal hold, izin Admin, identitas Donatur, alih CP Utama oleh Admin) bila step-up terakhir > 15 menit.

### 2.3 Sesi dan token (TD-09)
| Aspek | Nilai rancangan |
|---|---|
| Jenis | Token opaque 256-bit acak; DB menyimpan SHA-256 token |
| Masa berlaku | Idle 30 hari / absolut 90 hari untuk Donatur & CP (PWA, literasi digital rendah); Admin idle 30 menit / absolut 12 jam (asumsi TD-16) |
| Pencabutan | Logout, reset sandi, ganti No. WA, penonaktifan akun, hapus akun → semua sesi dicabut seketika |
| Transport | PWA memakai **cookie `HttpOnly; Secure; SameSite=Strict`** + header anti-CSRF agar token tidak dapat dibaca JavaScript (mengurangi dampak XSS). Header `Authorization: Bearer` hanya untuk klien non-browser (uji API) (TD-17) |
| Rotasi | Token diganti setelah login, step-up, dan ganti peran ke ADMIN |

## 3. Otorisasi: arsitektur policy

Setiap permintaan melewati tiga lapis di backend:

1. **AuthGuard**: memuat sesi, akun (status AKTIF), peran aktif, keanggotaan aktif, izin efektif **dari DB pada setiap permintaan** (cache maksimal dalam satu permintaan saja, NFR-030).
2. **Policy per tindakan** (`can(actor, action, resource)`): memeriksa izin + kepemilikan + status subjek + konflik kepentingan (BR-29).
3. **Guard state machine** di service: transisi hanya bila status sumber sesuai tabel transisi (NFR-009).

```
policy shipping.approveQuote(actor, shipment):
  require actor.activeRole == CP
  m = actor.activeMembership                       // dari DB
  require m.status == TERVERIFIKASI
  require m.organizationId == shipment.match.aidRequest.organizationId
  require m.role == PRIMARY or 'SETUJUI_ONGKIR' in m.permissions
  require org.status in (TERVERIFIKASI, DITANGGUHKAN?)  // lihat 4.3
```

Frontend boleh menyembunyikan tombol, tetapi **tidak** pernah menjadi kontrol keamanan.

### 3.1 Peran dalam satu akun (FR-132)
- Akun USER dapat memiliki profil Donatur dan satu keanggotaan CP aktif. Peran aktif dipilih per sesi; endpoint memeriksa peran aktif sehingga tindakan sebagai Donatur tidak dapat memakai hak CP sekaligus.
- Larangan silang: Donatur tidak dapat dicocokkan dengan organisasinya sendiri (BR-17, filter E4) karena filter membandingkan `donor_account_id` dengan `cp_memberships.account_id` organisasi (semua status kecuali NONAKTIF).
- Akun ADMIN dipisah secara struktur (`account_type`), sehingga Admin tidak dapat sekaligus menjadi Donatur/CP (BR-29).

## 4. Hak CP Utama vs CP Operasional (isu wajib 2)

### 4.1 Matriks teknis

| Kemampuan | Kode policy | CP Utama | CP Operasional | Dapat didelegasikan? |
|---|---|---|---|---|
| Lihat organisasi, CP, status | `org.view` | ✓ | ✓ | (dasar) |
| Kelola pengajuan, banding pengajuan, kebutuhan mendesak | `request.manage` | ✓ | bila `KELOLA_PENGAJUAN` | Ya |
| Konfirmasi terima, laporan kendala, status bayar, selisih | `receipt.manage` | ✓ | bila `KELOLA_PENERIMAAN` | Ya |
| Setujui/tolak ongkir, catat pemesanan organisasi | `fee.approve` | ✓ | bila `SETUJUI_ONGKIR` | Ya |
| Ubah data organisasi | `org.update` | ✓ | ✗ | **Tidak** |
| Undang/nonaktifkan CP, atur izin | `cp.manage` | ✓ | ✗ | **Tidak** |
| Alih CP Utama | `cp.transferPrimary` | ✓ | ✗ | **Tidak** |
| Nonaktifkan organisasi, banding organisasi/CP | `org.lifecycle` | ✓ | ✗ | **Tidak** |

### 4.2 Pencegahan celah delegasi
1. Enum `cp_permission` hanya berisi tiga izin yang dapat didelegasikan; hak eksklusif CP Utama tidak dapat disimpan sebagai izin.
2. `cp_permissions` hanya boleh untuk keanggotaan OPERATIONAL di organisasi yang sama dengan pemberi (trigger + policy).
3. CP Operasional tidak dapat mengubah izin siapa pun, termasuk dirinya.
4. Alih CP Utama: hanya ke CP Operasional TERVERIFIKASI organisasi yang sama; dalam satu transaksi: target → PRIMARY (izin dihapus karena tidak relevan), lama → OPERATIONAL **tanpa izin**; partial unique index menjamin satu CP Utama. Memerlukan OTP step-up CP Utama (TD-18) karena merupakan pengalihan kepemilikan.
5. Admin yang mengalihkan CP Utama (CP Utama NONAKTIF) wajib alasan, step-up, dan tunduk BR-29.
6. Undangan terikat pada `invited_phone_hmac`; akun yang menerima harus memiliki No. WA yang sama.
7. Pemeriksaan konsistensi dengan SKPL: tidak ditemukan konflik antara izin yang dapat didelegasikan dan hak eksklusif. Satu catatan: izin `SETUJUI_ONGKIR` juga mencakup "mencatat pemesanan oleh organisasi" (SKPL §6.2). Ini wajar karena pemesanan menimbulkan kewajiban biaya bagi organisasi, sama seperti persetujuan ongkir.

### 4.3 Status organisasi dan akses CP
| Status organisasi | CP dapat |
|---|---|
| DRAF, PERLU_REVISI | Melengkapi data & berkas (CP Utama) |
| MENUNGGU_VERIFIKASI | Melihat; transaksi yang sudah DALAM_PROSES tetap dapat diproses (ongkir, terima) agar penyaluran tidak macet |
| TERVERIFIKASI | Sesuai matriks |
| DITANGGUHKAN | Melihat; mengonfirmasi penerimaan pengiriman yang sudah DIKIRIM (SKPL §6.1 aturan 4). Persetujuan ongkir ditolak (pengiriman ditahan oleh FR-133) |
| NONAKTIF, DITOLAK | Melihat saja |

## 5. Pembatasan akses data & dokumen

### 5.1 Proyeksi data (FR-136, BR-24)
- Presenter terpisah per audiens. `CpView` dibangun hanya dari field yang diizinkan §9.3 SKPL; tidak ada mapping otomatis dari entitas.
- Label Donatur: `donor_anonymous=true` → "Donatur Anonim"; selain itu `display_name`. Nilai berasal dari salinan di `matches` (tidak berubah setelah persetujuan).
- CP tidak pernah menerima No. WA/email/alamat Donatur dalam kondisi apa pun. Koordinasi Metode 1 satu arah (Donatur menghubungi CP).
- Admin dasar melihat data Donatur yang diperlukan untuk objek di antreannya; di luar itu wajib `AKSES_IDENTITAS_DONATUR` + tujuan + step-up; setiap akses → `DONOR_IDENTITY_ACCESSED`.

### 5.2 Dokumen verifikasi (BR-26, FR-026, FR-072)
| Kontrol | Rancangan |
|---|---|
| Penyimpanan | Bucket privat; KTP & surat CP dengan envelope encryption (DEK per berkas, KEK di KMS); lainnya SSE-KMS |
| Akses | Pemilik; Admin `AKSES_DOKUMEN` (+ tujuan wajib) untuk sensitivitas TINGGI |
| URL | Presigned GET 5 menit (TO-12), satu objek, `Content-Disposition: inline`, tanpa listing. Untuk Admin, URL menunjuk ke **pratinjau ber-watermark** (pseudonim pengakses + waktu) yang dibuat worker dan dihapus setelah 10 menit |
| Unduhan | Header `inline` + tanpa tombol unduh di UI. Catatan: tangkapan layar tidak dapat dicegah secara teknis; watermark menjadi pencegah (TI-10) |
| Pencatatan | `FILE_ACCESSED` di audit (pseudonim) + tujuan di riwayat perubahan; pemilik dapat melihat riwayat akses tanpa identitas Admin (FR-069) |

### 5.3 Enkripsi data sensitif
| Data | Perlindungan |
|---|---|
| Transport | TLS 1.2+, HSTS (NFR-001) |
| DB at rest | Enkripsi disk DB terkelola |
| No. WA, email, alamat jemput, kontak kurir, endpoint push | Enkripsi kolom aplikasi (AES-256-GCM, kunci data dari KMS, rotasi tahunan dengan re-encrypt bertahap) + HMAC blind index untuk No. WA |
| Sandi | Argon2id |
| OTP, token sesi | HMAC/SHA-256, tidak disimpan asli |
| Berkas | §5.2 |
| Backup | Terenkripsi oleh penyedia; kunci terpisah |

## 6. Bootstrap Admin dan dua Admin (isu wajib 5)

### 6.1 Masalah
Aturan "Admin baru disetujui dua Admin" tidak dapat berjalan saat Admin belum ada atau hanya satu. Bootstrap juga tidak boleh menjadi pintu belakang permanen.

### 6.2 Rancangan (TD-21, perlu persetujuan PD-03)
1. **Tidak ada endpoint HTTP** untuk bootstrap. Bootstrap dijalankan sebagai perintah CLI satu kali dari lingkungan produksi oleh operator infrastruktur yang berwenang, memakai peran DB `bootstrap_operator` yang terpisah dari peran aplikasi.
2. Perintah bootstrap membuat **tepat dua** akun Admin (dua orang berbeda, No. WA berbeda), masing-masing berstatus aktif dengan izin `KELOLA_ADMIN`. Izin lain diberikan lewat alur dua Admin setelahnya. Kata sandi awal tidak pernah ditetapkan operator: setiap Admin menerima tautan aktivasi via OTP WA ke nomornya sendiri, berlaku 24 jam.
3. Setelah dua Admin aktif, `system_bootstrap.bootstrap_locked = true`. Perintah bootstrap menolak berjalan bila terkunci.
4. Event `ADMIN_BOOTSTRAPPED` tercatat di audit, termasuk pseudonim operator CLI (akun teknis) dan waktu.
5. **Break-glass** (bila Admin `KELOLA_ADMIN` aktif tinggal < 2, mis. satu Admin keluar): membuka kunci bootstrap memerlukan perubahan DB oleh dua operator infrastruktur (prosedur tertulis, misal persetujuan di sistem tiket) dan menghasilkan audit `BOOTSTRAP_UNLOCKED`. Ini prosedur operasional di luar aplikasi yang perlu disetujui PM (PD-03).
6. Aplikasi menolak tindakan yang membuat jumlah Admin AKTIF dengan `KELOLA_ADMIN` < 2 (cabut izin, nonaktifkan) kecuali lewat break-glass.

### 6.3 Mekanisme dua Admin
- `admin_requests` dengan `CHECK decided_by <> requested_by` dan target ≠ pengaju.
- Pengaju dan penyetuju wajib step-up OTP.
- Permintaan kedaluwarsa 7 hari → DITOLAK otomatis (T-ADM-02).
- **Mengurangi** hak (cabut izin) boleh oleh satu Admin `KELOLA_ADMIN` dan langsung berlaku, karena mengurangi risiko; tetap dibatasi aturan minimum 2 Admin.
- Realistis untuk operasi: minimal 2 Admin aktif adalah prasyarat sebelum uji coba (RD-14). Disarankan 3 Admin agar cuti satu orang tidak menghentikan tata kelola (PD-03).

### 6.4 Pencegahan eskalasi hak
| Vektor | Kontrol |
|---|---|
| Admin memberi izin ke diri sendiri | CHECK target ≠ pengaju; penyetuju ≠ pengaju |
| Dua Admin berkolusi | Semua tindakan tercatat; laporan bulanan perubahan izin ke PM (proses, TI-11) |
| CP Operasional menaikkan izin | Tidak ada endpoint; `cp.manage` hanya CP Utama |
| Akun USER menjadi Admin | `account_type` tidak dapat diubah lewat API |
| Manipulasi `organizationId` di request | Organisasi diambil dari keanggotaan aktif sesi |
| IDOR | Semua query objek difilter kepemilikan; 404 untuk objek tak berhak |
| Mass assignment | DTO whitelist (`forbidNonWhitelisted`) |
| Konfigurasi skor diubah sepihak | Versi konfigurasi baru diaktifkan oleh Admin berbeda dari pembuat (TD-27, PD-08) |

### 6.5 Konflik kepentingan (BR-29, SKPL §6.5)
Policy `+BR-29` menolak bila: subjek adalah akun Admin itu; organisasi memiliki CP dengan `phone_hmac` sama dengan No. WA Admin; Donatur dengan `phone_hmac` sama; banding atas keputusannya sendiri; atau ada `admin_conflict_declarations` aktif untuk subjek.

## 7. Audit log dan riwayat perubahan

| Aspek | Audit log | Riwayat perubahan |
|---|---|---|
| Isi | Pseudonim aktor, peran, kode aksi, objek, status lama/baru, kode alasan, hash | Nilai lama/baru field, teks alasan, tujuan akses, isi banding/laporan |
| Data pribadi | **Tidak ada** (objek yang merupakan orang memakai pseudonim) | Ada; dapat diredaksi |
| Mutasi | Append-only; trigger menolak UPDATE/DELETE; peran app tanpa hak UPDATE | Hanya redaksi (UPDATE terbatas ke kolom isi + `redacted_at`) |
| Integritas | Rantai hash; checkpoint harian; job verifikasi harian (NFR-008) | `content_hash` dicatat di audit; setelah redaksi, hash lama tetap membuktikan perubahan pernah terjadi |
| Akses | Admin (pseudonim) | `LIHAT_RIWAYAT_PERUBAHAN`, tercatat |
| Retensi | 5 tahun (RD-10, asumsi) | Redaksi saat subjek dihapus; selain itu 2 tahun |

Logger aplikasi (stdout) memakai redaksi otomatis untuk pola No. WA, email, NIK 16 digit, token, header `Authorization`, dan body permintaan pada endpoint berkas/autentikasi. Log aplikasi disimpan 30 hari (TD-28).

## 8. Penghapusan, pseudonimisasi, dan integritas audit (isu wajib 4)

Lima konsep berbeda yang dipisahkan secara teknis:

| Konsep | Arti | Mekanisme |
|---|---|---|
| **Penghapusan akun** | Hak subjek data (FR-068) | T-ACC-07/08: data akun ditombstone, profil & sesi dihapus, berkas dihapus |
| **Pseudonimisasi** | Audit tidak memuat identitas langsung | `audit_log` memakai `pseudonyms.pseudonym` acak; objek orang juga pseudonim |
| **Penghapusan kunci identitas** | Memutus hubungan pseudonim ↔ orang | Baris `pseudonyms` dihapus saat akun DIHAPUS; tidak ada salinan lain pemetaan (backup: lihat di bawah) |
| **Integritas audit** | Bukti bahwa log tidak diubah | Rantai hash atas kolom yang tidak memuat PII → tidak perlu diubah saat penghapusan |
| **Kewajiban retensi** | Data tertentu disimpan selama periode tertentu | Tabel retensi berbasis konfigurasi; legal hold menunda |

Alur T-ACC-08 (job, satu transaksi per akun):
1. Periksa: tidak ada transaksi tidak-akhir, tidak ada legal hold AKTIF pada akun/organisasi/transaksinya. Bila ada hold → tunda, pemilik diberi tahu tanpa rincian perkara.
2. Hapus/redaksi sesuai `task-04-desain-database.md` §6; crypto-shred berkas.
3. Redaksi `change_history` dengan `subject_account_ids` berisi akun.
4. Tulis audit `ACCOUNT_DELETED` (aktor SISTEM, `object_ref` = pseudonim) **sebelum** baris pseudonim dihapus, lalu hapus pseudonim.
5. Hasil: audit tetap utuh dan dapat diverifikasi; entri lama merujuk pseudonim yang tidak dapat lagi dihubungkan ke orang. Catatan penyaluran tetap ada tanpa data pribadi (tombstone).

Risiko yang tetap ada dan cara mengatasinya:
| Risiko | Penanganan |
|---|---|
| Re-identifikasi dari pola transaksi (mis. satu Donatur di satu kecamatan) | Data transaksi tidak memuat atribut pribadi; akses audit hanya Admin; dasbor publik ambang 5. Risiko residual dicatat (TI-12) |
| Backup masih memuat data sebelum dihapus | Backup terenkripsi, retensi backup 35 hari; setelah restore, job "replay penghapusan" menjalankan ulang daftar akun yang dihapus (`erasure_ledger` hanya berisi id tombstone, tanpa PII) (TD-29) |
| Teks bebas (alasan, catatan) memuat data orang lain | Disimpan di riwayat perubahan, bukan audit; redaksi juga berdasarkan `subject_account_ids` yang diisi service bila teks merujuk subjek |
| Hash `change_hash` atas isi berisi PII dapat dipakai menebak isi | Hash memakai HMAC dengan kunci rahasia, bukan SHA-256 polos (TD-15), sehingga tidak dapat dibandingkan dengan tebakan tanpa kunci |

## 9. Retensi dan legal hold

- Kebijakan retensi diambil dari `config_versions.params.retention` (nilai SKPL §9.4 sebagai asumsi RD-10). Job harian `retention.run` memilih kandidat dari index `files(status, retention_until)` dan tabel lain, **melewati** subjek dengan hold AKTIF, mencatat `RETENTION_DELETED` per objek dan ringkasan di `retention_runs`.
- Titik mulai retensi KTP: "keputusan verifikasi final". Untuk DITOLAK, keputusan dianggap final setelah jendela banding 30 hari lewat atau banding diputus (TI-05, perlu konfirmasi PD-09).
- Legal hold: hanya Admin `LEGAL_HOLD` + step-up; cakupan subjek dan turunannya (akun → hibah, pengiriman, berkas). Hold lewat `review_by` muncul di antrean Admin; tidak otomatis dicabut.
- **Pernyataan batasan**: kebijakan ini rancangan teknis untuk mendukung konfigurasi; nilai dan dasar hukumnya wajib divalidasi penasihat hukum sebelum produksi (RD-10, RD-13).

## 10. Rate limiting dan validasi input

| Kunci | Batas (asumsi, dapat dikonfigurasi) |
|---|---|
| OTP per nomor | 5 tantangan/jam; 10/hari |
| OTP per IP | 20/jam |
| Login per nomor | 5 gagal → kunci 15 menit (FR-137) |
| Login per IP | 30/menit |
| Reset sandi per nomor | 3/jam |
| API umum per sesi | 120/menit |
| Unggah berkas per akun | 30/jam |
| URL berkas per Admin | 60/jam (anomali dilaporkan ke dasbor) |

Implementasi: tabel `rate_limit_buckets` (fixed window) cukup untuk skala MVP (TD-19); dapat dipindah ke Redis bila beban naik.

Validasi input: DTO dengan whitelist dan tipe ketat; batas panjang semua string; normalisasi Unicode NFC; penolakan HTML/script pada teks bebas (disimpan sebagai teks, di-escape saat ditampilkan); validasi MIME dari magic bytes; batas ukuran body 1 MB (kecuali unggah berkas 5 MB); query SQL hanya parameterized (Kysely).

## 11. Pencegahan akses tidak sah dan kebocoran: daftar kontrol

1. Default deny: endpoint tanpa policy gagal saat startup (uji otomatis memastikan setiap route punya policy).
2. 404 untuk objek yang tidak boleh diketahui.
3. Header keamanan: HSTS, CSP ketat, `X-Content-Type-Options`, `Referrer-Policy: no-referrer` (mencegah URL bertanda tangan bocor via referrer).
4. CORS hanya origin PWA resmi.
5. Secret di secret manager; tidak ada secret di log.
6. Dependency scanning dan SAST di CI (testing §5).
7. Akses DB produksi oleh manusia hanya baca, lewat bastion, tercatat; tidak ada akses langsung ke tabel `pseudonyms` selain service audit.
