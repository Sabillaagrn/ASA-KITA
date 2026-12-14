-- ASA KITA — migrasi 0002: data referensi yang dibutuhkan semua environment
-- Kategori organisasi (SKPL §9.5, RD-16), daftar periksa (SKPL §10.4, A4),
-- konfigurasi skor versi 1 (SKPL §7.4, §8; semua nilai [Default RD-xx] = asumsi),
-- feature flag integrasi yang menunggu keputusan (RD-11, RD-12/PD-04).
--
-- CATATAN: data kecamatan, katalog, dan jasa kirim untuk wilayah uji coba
-- dimuat oleh seed development (database/seeds), BUKAN di sini, karena nilainya
-- masih contoh dan wajib diganti data resmi sebelum produksi.

INSERT INTO org_categories (code, label) VALUES
  ('MASJID_MUSALA', 'Masjid/Musala'),
  ('PANTI_ASUHAN', 'Panti asuhan'),
  ('PANTI_WREDA', 'Panti wreda'),
  ('YAYASAN_SOSIAL', 'Yayasan sosial'),
  ('KOMUNITAS_WARGA', 'Komunitas warga (RT/RW)'),
  ('PENDIDIKAN_NONFORMAL', 'Lembaga pendidikan nonformal'),
  ('DAPUR_UMUM_POSKO', 'Dapur umum/Posko bencana'),
  ('LAINNYA', 'Lainnya (keterangan wajib)');

INSERT INTO checklist_definitions (item_code, checklist_code, subject_type, label, mandatory_rule, locked, sort_order) VALUES
  ('CK-DON-01', 'CK-DON', 'DONATUR', 'No. WA terverifikasi OTP', 'WAJIB', true, 1),
  ('CK-DON-02', 'CK-DON', 'DONATUR', 'Nama wajar dan konsisten', 'WAJIB', true, 2),
  ('CK-DON-03', 'CK-DON', 'DONATUR', 'Tidak cocok dengan akun DITOLAK/DITANGGUHKAN', 'WAJIB', true, 3),
  ('CK-DON-04', 'CK-DON', 'DONATUR', 'Tidak ada laporan penyalahgunaan terbuka', 'WAJIB', true, 4),
  ('CK-DON-05', 'CK-DON', 'DONATUR', 'KTP diperiksa (bila indikator a-d terpicu)', 'WAJIB_BILA_TERPICU', true, 5),
  ('CK-ORG-01', 'CK-ORG', 'ORGANISASI', 'Nama, kategori, alamat lengkap dan konsisten dengan bukti', 'WAJIB', true, 1),
  ('CK-ORG-02', 'CK-ORG', 'ORGANISASI', 'Minimal satu bukti FR-084 sah dan terbaca', 'WAJIB', true, 2),
  ('CK-ORG-03', 'CK-ORG', 'ORGANISASI', 'Titik lokasi sesuai alamat (selisih <= 1 km)', 'WAJIB', true, 3),
  ('CK-ORG-04', 'CK-ORG', 'ORGANISASI', 'Kandidat duplikat sudah ditinjau', 'WAJIB', true, 4),
  ('CK-ORG-05', 'CK-ORG', 'ORGANISASI', 'CP Utama TERVERIFIKASI', 'WAJIB', true, 5),
  ('CK-ORG-06', 'CK-ORG', 'ORGANISASI', 'Verifikasi lapangan (bila dipilih sebagai bukti)', 'OPSIONAL', false, 6),
  ('CK-CP-01', 'CK-CP', 'CP', 'Nama di KTP sesuai nama akun', 'WAJIB', true, 1),
  ('CK-CP-02', 'CK-CP', 'CP', 'Surat penunjukan dari organisasi yang sama dan terbaca', 'WAJIB', true, 2),
  ('CK-CP-03', 'CK-CP', 'CP', 'No. WA terverifikasi OTP', 'WAJIB', true, 3),
  ('CK-CP-04', 'CK-CP', 'CP', 'Tidak tercatat sebagai CP organisasi lain yang aktif', 'WAJIB', true, 4),
  ('CK-ITM-01', 'CK-ITM', 'HIBAH', 'Foto sesuai item katalog dan jumlah wajar', 'WAJIB', true, 1),
  ('CK-ITM-02', 'CK-ITM', 'HIBAH', 'Kondisi layak pakai/konsumsi', 'WAJIB', true, 2),
  ('CK-ITM-03', 'CK-ITM', 'HIBAH', 'Makanan: halal, tersegel, batas layak >= 2 jam', 'WAJIB_BILA_MAKANAN', true, 3),
  ('CK-ITM-04', 'CK-ITM', 'HIBAH', 'Lokasi jemput dalam wilayah uji coba', 'WAJIB', true, 4),
  ('CK-ITM-05', 'CK-ITM', 'HIBAH', 'Tidak termasuk barang terlarang', 'WAJIB', true, 5),
  ('CK-REQ-01', 'CK-REQ', 'PENGAJUAN', 'Organisasi dan CP pembuat TERVERIFIKASI dan berizin', 'WAJIB', true, 1),
  ('CK-REQ-02', 'CK-REQ', 'PENGAJUAN', 'Item dan jumlah wajar terhadap jumlah penerima manfaat', 'WAJIB', true, 2),
  ('CK-REQ-03', 'CK-REQ', 'PENGAJUAN', 'Urgensi dan jumlah rentan didukung alasan/bukti; dikalibrasi bila perlu', 'WAJIB', true, 3),
  ('CK-REQ-04', 'CK-REQ', 'PENGAJUAN', 'Teks lolos filter adab', 'WAJIB', true, 4),
  ('CK-REQ-05', 'CK-REQ', 'PENGAJUAN', 'Tidak ada pengajuan ganda untuk kebutuhan yang sama', 'WAJIB', true, 5),
  ('CK-MAT-01', 'CK-MAT', 'MATCHING', 'Donatur & organisasi masih TERVERIFIKASI, tanpa tanda', 'WAJIB', true, 1),
  ('CK-MAT-02', 'CK-MAT', 'MATCHING', 'Item sama, alokasi benar', 'WAJIB', true, 2),
  ('CK-MAT-03', 'CK-MAT', 'MATCHING', 'Jarak dan metode kirim masuk akal', 'WAJIB', true, 3),
  ('CK-MAT-04', 'CK-MAT', 'MATCHING', 'Tidak ada konflik kepentingan (BR-17, BR-29)', 'WAJIB', true, 4),
  ('CK-MAT-05', 'CK-MAT', 'MATCHING', 'Bila bukan rekomendasi: alasan tertulis', 'WAJIB_BILA_BUKAN_REKOMENDASI', true, 5),
  ('CK-MAT-06', 'CK-MAT', 'MATCHING', 'Makanan: sisa layak cukup untuk respons dan kirim', 'WAJIB_BILA_MAKANAN', true, 6),
  ('CK-SHP-01', 'CK-SHP', 'PENGIRIMAN', 'Ongkir: penawaran terakhir DISETUJUI dan aktual <= disetujui, atau tanpa ongkir', 'WAJIB', true, 1),
  ('CK-SHP-02', 'CK-SHP', 'PENGIRIMAN', 'Rincian jasa, resi/ID pesanan lengkap', 'WAJIB', true, 2),
  ('CK-SHP-03', 'CK-SHP', 'PENGIRIMAN', 'Bukti kirim sesuai FR-097', 'WAJIB', true, 3),
  ('CK-SHP-04', 'CK-SHP', 'PENGIRIMAN', 'Makanan masih dalam batas layak', 'WAJIB_BILA_MAKANAN', true, 4),
  ('CK-SHP-05', 'CK-SHP', 'PENGIRIMAN', 'Bukti terima sesuai, tanpa wajah, jumlah diterima tercatat', 'WAJIB', true, 5);

-- Konfigurasi versi 1 — nilai bawaan SKPL v0.2. Semua masih ASUMSI (RD-xx) sampai dikonfirmasi PM.
INSERT INTO config_versions (version, params, assumptions, reason_text, is_active, activated_at) VALUES (
  1,
  '{
    "weights": {"U": "0.35", "K": "0.25", "L": "0.20", "P": "0.20"},
    "urgencyValues": {"MENDESAK": 100, "MINGGU_INI": 70, "REGULER": 40},
    "lFullDays": 30,
    "pStep": 25,
    "pWindowDays": 90,
    "radiusKm": {"BARANG": "25", "MAKANAN": "10"},
    "foodMinHoursAtMatch": 3,
    "foodMinHoursAtRegistration": 2,
    "quotaActiveRequests": 2,
    "rejectCooldownDays": 30,
    "biasRejectThreshold": 2,
    "candidateRunValidityMinutes": 15,
    "timeouts": {
      "TO01_matchResponseGoodsHours": 72,
      "TO02_matchResponseFoodMaxHours": 2,
      "TO03_quoteGoodsHours": 24,
      "TO04_quoteFoodHours": 1,
      "TO05_detailsGoodsHours": 48,
      "TO05_detailsFoodHours": 1,
      "TO06_receiptReminderHours": 24,
      "TO06_receiptEscalationHours": 72,
      "TO07_verificationSlaHours": 24,
      "TO08_appealSlaHours": 24,
      "TO09_accountDeletionHours": 72,
      "TO10_otpMinutes": 5,
      "TO11_inviteDays": 7,
      "TO12_fileUrlMinutes": 5
    },
    "retention": {
      "ktpDaysAfterFinalDecision": 30,
      "orgDocsDaysAfterInactive": 365,
      "proofPhotosDaysAfterShipmentEnd": 730,
      "changeHistoryDays": 730,
      "auditLogYears": 5,
      "notificationsDaysAfterRead": 180
    },
    "appealWindowDays": 30,
    "publicMetricsMinCell": 5
  }'::jsonb,
  '["RD-01","RD-02","RD-03","RD-04","RD-05","RD-06","RD-07","RD-08","RD-10","RD-17j","RD-18"]'::jsonb,
  'Konfigurasi awal dari SKPL v0.2 (nilai default, belum dikonfirmasi PM)',
  true,
  now()
);

INSERT INTO feature_flags (key, enabled, description) VALUES
  ('courier_booking_api', false, 'Integrasi API kurir otomatis. MVP: pemesanan manual (RD-11, A9).'),
  ('whatsapp_live', false, 'Pengiriman WhatsApp nyata. Menunggu PD-04 (penyedia & anggaran).'),
  ('admin_step_up_otp', true, 'OTP step-up untuk login Admin (PD-02, rekomendasi; menunggu konfirmasi PM).');
