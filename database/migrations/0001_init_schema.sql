-- ASA KITA — migrasi 0001: skema inti
-- Sumber: analysis/task-04/task-04-desain-database.md (v0.1) + SKPL v0.2 §7.
-- Seluruh waktu timestamptz (UTC). Status memakai enum PostgreSQL bernilai sama dengan SKPL §7.1.

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- =====================================================================
-- ENUM
-- =====================================================================
CREATE TYPE account_type AS ENUM ('USER', 'ADMIN');
CREATE TYPE account_status AS ENUM ('MENUNGGU_OTP', 'AKTIF', 'TERKUNCI_SEMENTARA', 'NONAKTIF', 'DALAM_PENGHAPUSAN', 'DIHAPUS');
CREATE TYPE otp_purpose AS ENUM ('REGISTRASI', 'RESET_SANDI', 'GANTI_NOMOR', 'UNDANGAN_CP', 'STEP_UP_ADMIN', 'STEP_UP_CP', 'AKTIVASI_ADMIN');
CREATE TYPE active_role AS ENUM ('DONATUR', 'CP', 'ADMIN');
CREATE TYPE donor_verification_status AS ENUM ('MENUNGGU_VERIFIKASI', 'PERLU_REVISI', 'TERVERIFIKASI', 'DITOLAK', 'DITANGGUHKAN');
CREATE TYPE admin_status AS ENUM ('AKTIF', 'NONAKTIF');
CREATE TYPE admin_created_via AS ENUM ('BOOTSTRAP', 'PERSETUJUAN');
CREATE TYPE admin_permission AS ENUM ('AKSES_DOKUMEN', 'AKSES_IDENTITAS_DONATUR', 'LEGAL_HOLD', 'KELOLA_KONFIGURASI', 'KELOLA_ADMIN', 'LIHAT_RIWAYAT_PERUBAHAN');
CREATE TYPE admin_request_type AS ENUM ('BUAT_ADMIN', 'BERI_IZIN', 'CABUT_IZIN', 'NONAKTIFKAN_ADMIN');
CREATE TYPE admin_request_status AS ENUM ('MENUNGGU_PERSETUJUAN', 'DISETUJUI', 'DITOLAK');
CREATE TYPE org_status AS ENUM ('DRAF', 'MENUNGGU_VERIFIKASI', 'PERLU_REVISI', 'TERVERIFIKASI', 'DITOLAK', 'DITANGGUHKAN', 'NONAKTIF');
CREATE TYPE cp_role AS ENUM ('PRIMARY', 'OPERATIONAL');
CREATE TYPE cp_status AS ENUM ('DIUNDANG', 'MENUNGGU_VERIFIKASI', 'PERLU_REVISI', 'TERVERIFIKASI', 'DITOLAK', 'NONAKTIF');
-- Hanya izin yang BOLEH didelegasikan (keputusan A2). Hak eksklusif CP Utama sengaja tidak ada di enum ini.
CREATE TYPE cp_permission AS ENUM ('KELOLA_PENGAJUAN', 'KELOLA_PENERIMAAN', 'SETUJUI_ONGKIR');
CREATE TYPE dup_reason AS ENUM ('NAMA_MIRIP', 'ALAMAT_SAMA', 'WA_CP_SAMA');
CREATE TYPE verification_subject AS ENUM ('DONATUR', 'ORGANISASI', 'CP', 'HIBAH', 'PENGAJUAN', 'MATCHING', 'PENGIRIMAN');
CREATE TYPE checklist_result AS ENUM ('LOLOS', 'GAGAL', 'TIDAK_BERLAKU');
CREATE TYPE checklist_rule AS ENUM ('WAJIB', 'WAJIB_BILA_MAKANAN', 'WAJIB_BILA_TERPICU', 'WAJIB_BILA_BUKAN_REKOMENDASI', 'OPSIONAL');
CREATE TYPE verification_decision AS ENUM ('TERVERIFIKASI', 'PERLU_REVISI', 'DITOLAK');
CREATE TYPE field_visit_result AS ENUM ('SESUAI', 'TIDAK_SESUAI', 'TIDAK_DAPAT_DIKUNJUNGI');
CREATE TYPE flag_subject AS ENUM ('AKUN', 'ORGANISASI', 'HIBAH', 'PENGIRIMAN', 'DONATUR', 'PENGAJUAN');
CREATE TYPE flag_kind AS ENUM ('DICURIGAI', 'DITAHAN', 'BIAS', 'ESKALASI');
CREATE TYPE urgency AS ENUM ('MENDESAK', 'MINGGU_INI', 'REGULER');
CREATE TYPE request_status AS ENUM ('DIAJUKAN', 'PERLU_REVISI', 'TERVERIFIKASI', 'DALAM_PROSES', 'TERPENUHI', 'DITOLAK', 'DIBATALKAN');
CREATE TYPE donation_kind AS ENUM ('BARANG', 'MAKANAN');
CREATE TYPE item_condition AS ENUM ('BARU', 'LAYAK_PAKAI');
CREATE TYPE delivery_method AS ENUM ('METODE_1', 'METODE_2');
CREATE TYPE donation_status AS ENUM ('DIAJUKAN', 'PERLU_REVISI', 'TERVERIFIKASI', 'DALAM_PROSES', 'TERSALURKAN', 'DITOLAK', 'DITARIK', 'KEDALUWARSA', 'TIDAK_TERSEDIA');
CREATE TYPE candidate_direction AS ENUM ('UNTUK_HIBAH', 'UNTUK_PENGAJUAN');
CREATE TYPE snapshot_reason AS ENUM ('VERIFIKASI', 'KANDIDAT', 'KALIBRASI', 'BANDING');
CREATE TYPE match_status AS ENUM ('DICOCOKKAN', 'DISETUJUI_DONATUR', 'TUNTAS', 'DITOLAK_DONATUR', 'KEDALUWARSA', 'DIBATALKAN');
CREATE TYPE donor_reject_reason AS ENUM ('BARANG_TIDAK_TERSEDIA', 'JARAK_TERLALU_JAUH', 'ONGKIR_ATAU_PENGIRIMAN', 'WAKTU_TIDAK_SESUAI', 'LAINNYA');
CREATE TYPE courier_type AS ENUM ('RELAWAN', 'KURIR_LOKAL', 'LAYANAN_DARING');
CREATE TYPE shipment_status AS ENUM ('MENUNGGU_RINCIAN', 'MENUNGGU_PERSETUJUAN_ONGKIR', 'SIAP_DIKIRIM', 'KURIR_DIPESAN', 'MENUNGGU_PERSETUJUAN_ULANG', 'DIKIRIM', 'DITERIMA', 'SELESAI', 'GAGAL', 'DIBATALKAN');
CREATE TYPE m1_mode AS ENUM ('ANTAR_SENDIRI', 'KURIR_PIHAK_KETIGA');
CREATE TYPE booked_by AS ENUM ('ASA_KITA', 'ORGANISASI');
CREATE TYPE payment_status AS ENUM ('BELUM', 'SUDAH');
CREATE TYPE quote_status AS ENUM ('DIAJUKAN', 'DISETUJUI', 'DITOLAK', 'KEDALUWARSA', 'DIGANTIKAN', 'DIBATALKAN');
CREATE TYPE payment_mode AS ENUM ('BAYAR_DI_TUJUAN', 'DIBAYAR_ORG_SAAT_PESAN');
CREATE TYPE quote_proposer AS ENUM ('DONATUR', 'ADMIN');
CREATE TYPE appeal_type AS ENUM ('PENOLAKAN_DONATUR', 'PENOLAKAN_ORGANISASI', 'PENOLAKAN_CP', 'PENOLAKAN_PENGAJUAN', 'PENOLAKAN_HIBAH', 'KEBUTUHAN_MENDESAK', 'KENDALA_PENYALURAN');
CREATE TYPE appeal_status AS ENUM ('DIAJUKAN', 'DITINJAU', 'DITERIMA', 'DITOLAK');
CREATE TYPE report_type AS ENUM ('KENDALA', 'PENYALAHGUNAAN', 'SELISIH_ONGKIR');
CREATE TYPE report_status AS ENUM ('TERBUKA', 'SELESAI');
CREATE TYPE actor_kind AS ENUM ('AKUN', 'SISTEM');
CREATE TYPE file_kind AS ENUM ('KTP', 'SURAT_CP', 'DOK_ORGANISASI', 'DOK_PENGAJUAN', 'FOTO_HIBAH', 'BUKTI_KIRIM', 'BUKTI_TERIMA', 'DOK_MITRA');
CREATE TYPE file_subject AS ENUM ('DONATUR', 'ORGANISASI', 'CP', 'HIBAH', 'PENGAJUAN', 'PENGIRIMAN', 'MITRA');
CREATE TYPE file_sensitivity AS ENUM ('TINGGI', 'SEDANG');
CREATE TYPE file_status AS ENUM ('MENUNGGU_UNGGAH', 'AKTIF', 'DIHAPUS');
CREATE TYPE file_encryption AS ENUM ('SSE', 'ENVELOPE');
CREATE TYPE audit_actor_role AS ENUM ('DONATUR', 'CP_UTAMA', 'CP_OPERASIONAL', 'ADMIN', 'SISTEM', 'PUBLIK');
CREATE TYPE legal_hold_subject AS ENUM ('AKUN', 'ORGANISASI', 'PENGAJUAN', 'HIBAH', 'PENGIRIMAN');
CREATE TYPE legal_hold_status AS ENUM ('AKTIF', 'DICABUT');
CREATE TYPE notification_channel AS ENUM ('DALAM_APLIKASI', 'PUSH', 'WHATSAPP');
CREATE TYPE notification_status AS ENUM ('ANTRE', 'TERKIRIM', 'GAGAL');
CREATE TYPE partner_status AS ENUM ('MENUNGGU_VERIFIKASI', 'TERVERIFIKASI', 'NONAKTIF');

-- =====================================================================
-- Fungsi umum
-- =====================================================================
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION reject_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Tabel % bersifat append-only/immutable (operasi % ditolak)', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'P0001';
END $$;

-- =====================================================================
-- Data master (M15)
-- =====================================================================
CREATE TABLE districts (
  id            varchar(20) PRIMARY KEY,
  name          varchar(100) NOT NULL,
  regency       varchar(100) NOT NULL,
  centroid_lat  numeric(9,6) NOT NULL,
  centroid_lng  numeric(9,6) NOT NULL,
  is_pilot      boolean NOT NULL DEFAULT false,
  boundary      jsonb NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE org_categories (
  code    varchar(30) PRIMARY KEY,
  label   varchar(100) NOT NULL,
  active  boolean NOT NULL DEFAULT true
);

CREATE TABLE catalog_items (
  id        varchar(40) PRIMARY KEY,
  name      varchar(100) NOT NULL,
  category  varchar(50) NOT NULL,
  unit      varchar(20) NOT NULL,
  kind      donation_kind NOT NULL,
  active    boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE courier_services (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          varchar(100) NOT NULL,
  type          courier_type NOT NULL,
  supports_cod  boolean NOT NULL DEFAULT false,
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE blocked_words (
  id      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  word    varchar(60) NOT NULL UNIQUE,
  active  boolean NOT NULL DEFAULT true
);

CREATE TABLE feature_flags (
  key         varchar(60) PRIMARY KEY,
  enabled     boolean NOT NULL DEFAULT false,
  description varchar(300) NULL,
  updated_by  uuid NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- =====================================================================
-- Identitas & akses (M01, M16)
-- =====================================================================
CREATE TABLE accounts (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_type          account_type NOT NULL DEFAULT 'USER',
  name                  varchar(100) NOT NULL,
  phone_enc             bytea NULL,
  phone_hmac            bytea NULL,
  email_enc             bytea NULL,
  district_id           varchar(20) NULL REFERENCES districts(id),
  password_hash         text NULL,
  status                account_status NOT NULL DEFAULT 'MENUNGGU_OTP',
  failed_login_count    smallint NOT NULL DEFAULT 0,
  locked_until          timestamptz NULL,
  age_declared_at       timestamptz NULL,
  text_scale            smallint NOT NULL DEFAULT 100 CHECK (text_scale BETWEEN 100 AND 200),
  deletion_requested_at timestamptz NULL,
  deletion_scheduled_for timestamptz NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  version               integer NOT NULL DEFAULT 1,
  CONSTRAINT accounts_deleted_has_no_pii CHECK (
    status <> 'DIHAPUS' OR (phone_enc IS NULL AND phone_hmac IS NULL AND email_enc IS NULL AND password_hash IS NULL AND name = '[dihapus]')
  ),
  CONSTRAINT accounts_live_has_phone CHECK (status = 'DIHAPUS' OR phone_hmac IS NOT NULL)
);
CREATE UNIQUE INDEX accounts_phone_hmac_live_uq ON accounts (phone_hmac) WHERE status <> 'DIHAPUS';
CREATE INDEX accounts_status_idx ON accounts (status);
CREATE TRIGGER accounts_updated_at BEFORE UPDATE ON accounts FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE otp_challenges (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_hmac   bytea NOT NULL,
  account_id   uuid NULL REFERENCES accounts(id) ON DELETE CASCADE,
  purpose      otp_purpose NOT NULL,
  code_hmac    bytea NOT NULL,
  digits       smallint NOT NULL DEFAULT 4,
  payload      jsonb NULL,
  expires_at   timestamptz NOT NULL,
  attempts     smallint NOT NULL DEFAULT 0,
  consumed_at  timestamptz NULL,
  last_sent_at timestamptz NOT NULL DEFAULT now(),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX otp_challenges_lookup_idx ON otp_challenges (phone_hmac, purpose, created_at DESC);

CREATE TABLE sessions (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id           uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  token_hash           bytea NOT NULL UNIQUE,
  csrf_token_hash      bytea NULL,
  active_role          active_role NULL,
  active_membership_id uuid NULL,
  step_up_at           timestamptz NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  last_seen_at         timestamptz NOT NULL DEFAULT now(),
  idle_expires_at      timestamptz NOT NULL,
  absolute_expires_at  timestamptz NOT NULL,
  revoked_at           timestamptz NULL
);
CREATE INDEX sessions_account_live_idx ON sessions (account_id) WHERE revoked_at IS NULL;

CREATE TABLE consents (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id      uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  consent_version varchar(20) NOT NULL,
  accepted_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, consent_version)
);

CREATE TABLE push_subscriptions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  endpoint_enc bytea NOT NULL,
  keys_enc    bytea NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  revoked_at  timestamptz NULL
);

-- Donatur (A5)
CREATE TABLE donor_profiles (
  account_id          uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  verification_status donor_verification_status NOT NULL DEFAULT 'MENUNGGU_VERIFIKASI',
  display_name        varchar(60) NULL,
  is_anonymous        boolean NOT NULL DEFAULT false,
  ktp_required        boolean NOT NULL DEFAULT false,
  ktp_indicator       varchar(1) NULL CHECK (ktp_indicator IN ('a','b','c','d')),
  verified_at         timestamptz NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  version             integer NOT NULL DEFAULT 1
);
CREATE TRIGGER donor_profiles_updated_at BEFORE UPDATE ON donor_profiles FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Admin (FR-131)
CREATE TABLE admin_profiles (
  account_id  uuid PRIMARY KEY REFERENCES accounts(id),
  status      admin_status NOT NULL DEFAULT 'AKTIF',
  created_via admin_created_via NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE admin_requests (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type            admin_request_type NOT NULL,
  target_admin_id uuid NULL REFERENCES admin_profiles(account_id),
  payload         jsonb NOT NULL DEFAULT '{}'::jsonb,
  requested_by    uuid NOT NULL REFERENCES admin_profiles(account_id),
  status          admin_request_status NOT NULL DEFAULT 'MENUNGGU_PERSETUJUAN',
  decided_by      uuid NULL REFERENCES admin_profiles(account_id),
  decided_at      timestamptz NULL,
  expires_at      timestamptz NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  version         integer NOT NULL DEFAULT 1,
  CONSTRAINT admin_requests_four_eyes CHECK (decided_by IS NULL OR decided_by <> requested_by),
  CONSTRAINT admin_requests_not_self CHECK (target_admin_id IS NULL OR target_admin_id <> requested_by)
);
CREATE INDEX admin_requests_status_idx ON admin_requests (status, expires_at);

CREATE TABLE admin_permissions (
  admin_id               uuid NOT NULL REFERENCES admin_profiles(account_id),
  permission             admin_permission NOT NULL,
  granted_at             timestamptz NOT NULL DEFAULT now(),
  granted_via_request_id uuid NULL REFERENCES admin_requests(id),
  PRIMARY KEY (admin_id, permission)
);

CREATE TABLE admin_conflict_declarations (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id     uuid NOT NULL REFERENCES admin_profiles(account_id),
  subject_type varchar(30) NOT NULL,
  subject_id   uuid NOT NULL,
  declared_at  timestamptz NOT NULL DEFAULT now(),
  revoked_at   timestamptz NULL
);
CREATE INDEX admin_conflicts_subject_idx ON admin_conflict_declarations (subject_type, subject_id) WHERE revoked_at IS NULL;

CREATE TABLE system_bootstrap (
  id                smallint PRIMARY KEY CHECK (id = 1),
  bootstrap_locked  boolean NOT NULL DEFAULT false,
  locked_at         timestamptz NULL,
  admins_created    smallint NOT NULL DEFAULT 0
);
INSERT INTO system_bootstrap (id) VALUES (1);

-- BR-29: akun ADMIN tidak boleh punya profil Donatur/keanggotaan CP; profil Admin hanya untuk akun ADMIN.
CREATE OR REPLACE FUNCTION assert_account_type() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  t account_type;
  acc uuid;
BEGIN
  IF TG_TABLE_NAME = 'admin_profiles' OR TG_TABLE_NAME = 'donor_profiles' THEN
    acc := NEW.account_id;
  ELSE
    acc := NEW.account_id;
  END IF;
  IF acc IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT account_type INTO t FROM accounts WHERE id = acc;
  IF TG_TABLE_NAME = 'admin_profiles' AND t <> 'ADMIN' THEN
    RAISE EXCEPTION 'BR-29: profil Admin hanya untuk akun ADMIN' USING ERRCODE = 'P0001';
  ELSIF TG_TABLE_NAME <> 'admin_profiles' AND t = 'ADMIN' THEN
    RAISE EXCEPTION 'BR-29: akun Admin tidak boleh memiliki peran Donatur/CP' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER admin_profiles_type_guard BEFORE INSERT OR UPDATE ON admin_profiles FOR EACH ROW EXECUTE FUNCTION assert_account_type();
CREATE TRIGGER donor_profiles_type_guard BEFORE INSERT OR UPDATE ON donor_profiles FOR EACH ROW EXECUTE FUNCTION assert_account_type();

-- =====================================================================
-- Organisasi & CP (M02)
-- =====================================================================
CREATE TABLE organizations (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                varchar(150) NOT NULL,
  name_normalized     varchar(150) NOT NULL,
  category_code       varchar(30) NOT NULL REFERENCES org_categories(code),
  category_other      varchar(60) NULL,
  address_line        varchar(300) NOT NULL,
  address_normalized  varchar(300) NOT NULL,
  district_id         varchar(20) NOT NULL REFERENCES districts(id),
  lat                 numeric(9,6) NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng                 numeric(9,6) NOT NULL CHECK (lng BETWEEN -180 AND 180),
  description         varchar(1000) NOT NULL DEFAULT '',
  status              org_status NOT NULL DEFAULT 'DRAF',
  public_name_consent boolean NOT NULL DEFAULT false,
  verified_at         timestamptz NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  version             integer NOT NULL DEFAULT 1,
  CONSTRAINT organizations_category_other CHECK (category_code <> 'LAINNYA' OR category_other IS NOT NULL)
);
CREATE INDEX organizations_district_cat_status_idx ON organizations (district_id, category_code, status);
CREATE INDEX organizations_district_name_idx ON organizations (district_id, name_normalized);
CREATE INDEX organizations_name_trgm_idx ON organizations USING gin (name_normalized gin_trgm_ops);
CREATE INDEX organizations_queue_idx ON organizations (created_at) WHERE status = 'MENUNGGU_VERIFIKASI';
CREATE TRIGGER organizations_updated_at BEFORE UPDATE ON organizations FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE cp_memberships (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id     uuid NOT NULL REFERENCES organizations(id),
  account_id          uuid NULL REFERENCES accounts(id),
  invited_phone_hmac  bytea NULL,
  invite_token_hash   bytea NULL UNIQUE,
  role                cp_role NOT NULL,
  status              cp_status NOT NULL,
  position_title      varchar(60) NULL,
  invited_by          uuid NULL REFERENCES cp_memberships(id),
  invite_expires_at   timestamptz NULL,
  verified_at         timestamptz NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  version             integer NOT NULL DEFAULT 1,
  CONSTRAINT cp_memberships_invite_or_account CHECK (account_id IS NOT NULL OR invited_phone_hmac IS NOT NULL OR status = 'NONAKTIF')
);
-- I-6: tepat satu CP Utama tidak-NONAKTIF per organisasi
CREATE UNIQUE INDEX cp_memberships_one_primary_uq ON cp_memberships (organization_id) WHERE role = 'PRIMARY' AND status NOT IN ('NONAKTIF', 'DITOLAK');
-- FR-083: satu keanggotaan aktif per akun
CREATE UNIQUE INDEX cp_memberships_one_active_per_account_uq ON cp_memberships (account_id) WHERE account_id IS NOT NULL AND status NOT IN ('NONAKTIF', 'DITOLAK');
CREATE INDEX cp_memberships_org_idx ON cp_memberships (organization_id, status);
CREATE INDEX cp_memberships_queue_idx ON cp_memberships (created_at) WHERE status = 'MENUNGGU_VERIFIKASI';
CREATE TRIGGER cp_memberships_updated_at BEFORE UPDATE ON cp_memberships FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER cp_memberships_type_guard BEFORE INSERT OR UPDATE ON cp_memberships FOR EACH ROW EXECUTE FUNCTION assert_account_type();

CREATE TABLE cp_permissions (
  membership_id uuid NOT NULL REFERENCES cp_memberships(id) ON DELETE CASCADE,
  permission    cp_permission NOT NULL,
  granted_by    uuid NOT NULL REFERENCES cp_memberships(id),
  granted_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (membership_id, permission)
);

-- Izin hanya untuk CP OPERATIONAL, diberikan oleh CP Utama organisasi yang sama (A2)
CREATE OR REPLACE FUNCTION cp_permissions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target cp_memberships%ROWTYPE;
  grantor cp_memberships%ROWTYPE;
BEGIN
  SELECT * INTO target FROM cp_memberships WHERE id = NEW.membership_id;
  SELECT * INTO grantor FROM cp_memberships WHERE id = NEW.granted_by;
  IF target.role <> 'OPERATIONAL' THEN
    RAISE EXCEPTION 'Izin CP hanya untuk CP Operasional' USING ERRCODE = 'P0001';
  END IF;
  IF grantor.role <> 'PRIMARY' OR grantor.organization_id <> target.organization_id THEN
    RAISE EXCEPTION 'Izin CP hanya dapat diberikan CP Utama organisasi yang sama' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER cp_permissions_guard_trg BEFORE INSERT OR UPDATE ON cp_permissions FOR EACH ROW EXECUTE FUNCTION cp_permissions_guard();

CREATE TABLE org_duplicate_candidates (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id       uuid NOT NULL REFERENCES organizations(id),
  other_organization_id uuid NOT NULL REFERENCES organizations(id),
  reason                dup_reason NOT NULL,
  similarity            numeric(3,2) NULL,
  reviewed_by           uuid NULL REFERENCES admin_profiles(account_id),
  reviewed_at           timestamptz NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, other_organization_id, reason)
);

-- =====================================================================
-- Riwayat perubahan (dapat diredaksi) — dibuat sebelum tabel yang merujuknya
-- =====================================================================
CREATE TABLE change_history (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  at                  timestamptz NOT NULL DEFAULT now(),
  object_type         varchar(30) NOT NULL,
  object_id           uuid NOT NULL,
  field_changes       jsonb NOT NULL DEFAULT '[]'::jsonb,
  free_text           jsonb NOT NULL DEFAULT '{}'::jsonb,
  subject_account_ids uuid[] NOT NULL DEFAULT '{}',
  redacted_at         timestamptz NULL,
  content_hash        bytea NOT NULL
);
CREATE INDEX change_history_object_idx ON change_history (object_type, object_id, at);
CREATE INDEX change_history_subjects_idx ON change_history USING gin (subject_account_ids);

-- =====================================================================
-- Verifikasi (M03)
-- =====================================================================
CREATE TABLE checklist_definitions (
  item_code       varchar(20) PRIMARY KEY,
  checklist_code  varchar(10) NOT NULL,
  subject_type    verification_subject NOT NULL,
  label           varchar(300) NOT NULL,
  mandatory_rule  checklist_rule NOT NULL,
  active          boolean NOT NULL DEFAULT true,
  locked          boolean NOT NULL DEFAULT false,
  sort_order      smallint NOT NULL DEFAULT 0
);

CREATE TABLE checklist_results (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_type   verification_subject NOT NULL,
  subject_id     uuid NOT NULL,
  checklist_code varchar(10) NOT NULL,
  item_code      varchar(20) NOT NULL REFERENCES checklist_definitions(item_code),
  result         checklist_result NOT NULL,
  checked_by     uuid NULL REFERENCES admin_profiles(account_id),
  checked_at     timestamptz NOT NULL DEFAULT now(),
  note_ref       uuid NULL REFERENCES change_history(id)
);
CREATE INDEX checklist_results_lookup_idx ON checklist_results (subject_type, subject_id, item_code, checked_at DESC);

CREATE TABLE verification_decisions (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_type          verification_subject NOT NULL,
  subject_id            uuid NOT NULL,
  decision              verification_decision NOT NULL,
  reason_code           varchar(40) NULL,
  reason_ref            uuid NULL REFERENCES change_history(id),
  decided_by            uuid NOT NULL REFERENCES admin_profiles(account_id),
  decided_at            timestamptz NOT NULL DEFAULT now(),
  appeal_window_ends_at timestamptz NULL,
  CONSTRAINT verification_decisions_reason CHECK (decision = 'TERVERIFIKASI' OR reason_code IS NOT NULL)
);
CREATE INDEX verification_decisions_subject_idx ON verification_decisions (subject_type, subject_id, decided_at DESC);

CREATE TABLE field_visits (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  executor        varchar(100) NOT NULL,
  visited_on      date NOT NULL,
  result          field_visit_result NOT NULL,
  note_ref        uuid NULL REFERENCES change_history(id),
  recorded_by     uuid NOT NULL REFERENCES admin_profiles(account_id),
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE flags (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_type flag_subject NOT NULL,
  subject_id   uuid NOT NULL,
  kind         flag_kind NOT NULL,
  reason_code  varchar(40) NOT NULL,
  set_by       uuid NULL REFERENCES admin_profiles(account_id),
  set_at       timestamptz NOT NULL DEFAULT now(),
  cleared_by   uuid NULL REFERENCES admin_profiles(account_id),
  cleared_at   timestamptz NULL
);
CREATE UNIQUE INDEX flags_active_uq ON flags (subject_type, subject_id, kind) WHERE cleared_at IS NULL;

-- =====================================================================
-- Banding (M10) — dibuat sebelum aid_requests karena dirujuk quota_exception_appeal_id
-- =====================================================================
CREATE TABLE appeals (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type                 appeal_type NOT NULL,
  decision_id          uuid NULL REFERENCES verification_decisions(id),
  subject_type         varchar(30) NOT NULL,
  subject_id           uuid NOT NULL,
  appellant_account_id uuid NOT NULL REFERENCES accounts(id),
  body_ref             uuid NOT NULL REFERENCES change_history(id),
  status               appeal_status NOT NULL DEFAULT 'DIAJUKAN',
  reviewer_admin_id    uuid NULL REFERENCES admin_profiles(account_id),
  sla_paused           boolean NOT NULL DEFAULT false,
  decided_at           timestamptz NULL,
  quota_exception_used boolean NOT NULL DEFAULT false,
  created_at           timestamptz NOT NULL DEFAULT now(),
  version              integer NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX appeals_one_per_decision_uq ON appeals (decision_id) WHERE decision_id IS NOT NULL;
CREATE INDEX appeals_queue_idx ON appeals (status, created_at);

-- =====================================================================
-- Pengajuan & hibah (M04, M05)
-- =====================================================================
CREATE TABLE aid_requests (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id            uuid NOT NULL REFERENCES organizations(id),
  created_by_membership_id   uuid NOT NULL REFERENCES cp_memberships(id),
  catalog_item_id            varchar(40) NOT NULL REFERENCES catalog_items(id),
  qty_requested              integer NOT NULL CHECK (qty_requested > 0),
  qty_fulfilled              integer NOT NULL DEFAULT 0 CHECK (qty_fulfilled >= 0),
  beneficiaries              integer NOT NULL CHECK (beneficiaries > 0),
  vulnerable_count           integer NOT NULL CHECK (vulnerable_count >= 0),
  vulnerable_count_verified  integer NULL CHECK (vulnerable_count_verified >= 0),
  urgency                    urgency NOT NULL,
  urgency_verified           urgency NULL,
  reason_text                varchar(500) NOT NULL,
  status                     request_status NOT NULL DEFAULT 'DIAJUKAN',
  first_verified_at          timestamptz NULL,
  quota_exception_appeal_id  uuid NULL UNIQUE REFERENCES appeals(id),
  honesty_declared_at        timestamptz NOT NULL,
  cancel_reason_code         varchar(40) NULL,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  version                    integer NOT NULL DEFAULT 1,
  CONSTRAINT aid_requests_fulfilled_le_requested CHECK (qty_fulfilled <= qty_requested),         -- I-7
  CONSTRAINT aid_requests_vulnerable_le_n CHECK (vulnerable_count <= beneficiaries),
  CONSTRAINT aid_requests_vulnerable_verified_le_n CHECK (vulnerable_count_verified IS NULL OR vulnerable_count_verified <= beneficiaries)
);
CREATE INDEX aid_requests_status_item_idx ON aid_requests (status, catalog_item_id);
CREATE INDEX aid_requests_org_status_idx ON aid_requests (organization_id, status);
CREATE INDEX aid_requests_queue_idx ON aid_requests (created_at) WHERE status = 'DIAJUKAN';
CREATE TRIGGER aid_requests_updated_at BEFORE UPDATE ON aid_requests FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE aid_request_attachments (
  aid_request_id uuid NOT NULL REFERENCES aid_requests(id),
  file_id        uuid NOT NULL,
  PRIMARY KEY (aid_request_id, file_id)
);

CREATE TABLE donations (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  donor_account_id        uuid NOT NULL REFERENCES accounts(id),
  catalog_item_id         varchar(40) NOT NULL REFERENCES catalog_items(id),
  kind                    donation_kind NOT NULL,
  description             varchar(300) NULL,
  qty_total               integer NOT NULL CHECK (qty_total > 0),
  qty_distributed         integer NOT NULL DEFAULT 0 CHECK (qty_distributed >= 0),
  condition               item_condition NULL,
  is_halal                boolean NULL,
  is_sealed               boolean NULL,
  best_before             timestamptz NULL,
  pickup_lat              numeric(9,6) NULL,
  pickup_lng              numeric(9,6) NULL,
  pickup_district_id      varchar(20) NOT NULL REFERENCES districts(id),
  pickup_address_enc      bytea NULL,
  ready_from              timestamptz NOT NULL,
  ready_until             timestamptz NOT NULL,
  preferred_method        delivery_method NOT NULL,
  status                  donation_status NOT NULL DEFAULT 'DIAJUKAN',
  verified_at             timestamptz NULL,
  eligibility_declared_at timestamptz NOT NULL,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  version                 integer NOT NULL DEFAULT 1,
  CONSTRAINT donations_distributed_le_total CHECK (qty_distributed <= qty_total),               -- I-7
  CONSTRAINT donations_ready_window CHECK (ready_until > ready_from),
  CONSTRAINT donations_food_fields CHECK (kind <> 'MAKANAN' OR (best_before IS NOT NULL AND is_halal IS TRUE AND is_sealed IS TRUE)),
  CONSTRAINT donations_goods_condition CHECK (kind <> 'BARANG' OR condition IS NOT NULL),
  CONSTRAINT donations_pickup_coords CHECK (status IN ('TERSALURKAN','DITARIK','KEDALUWARSA','TIDAK_TERSEDIA','DITOLAK') OR (pickup_lat IS NOT NULL AND pickup_lng IS NOT NULL))
);
CREATE INDEX donations_status_kind_item_idx ON donations (status, kind, catalog_item_id);
CREATE INDEX donations_food_expiry_idx ON donations (status, best_before) WHERE kind = 'MAKANAN';
CREATE INDEX donations_donor_idx ON donations (donor_account_id, status);
CREATE TRIGGER donations_updated_at BEFORE UPDATE ON donations FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE donation_photos (
  donation_id uuid NOT NULL REFERENCES donations(id),
  file_id     uuid NOT NULL,
  PRIMARY KEY (donation_id, file_id)
);

-- =====================================================================
-- Skor & matching (M06, M07)
-- =====================================================================
CREATE TABLE config_versions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version      integer NOT NULL UNIQUE,
  params       jsonb NOT NULL,
  assumptions  jsonb NOT NULL DEFAULT '[]'::jsonb,
  reason_text  varchar(500) NOT NULL,
  created_by   uuid NULL REFERENCES admin_profiles(account_id),
  activated_by uuid NULL REFERENCES admin_profiles(account_id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  activated_at timestamptz NULL,
  is_active    boolean NOT NULL DEFAULT false,
  CONSTRAINT config_versions_four_eyes CHECK (activated_by IS NULL OR created_by IS NULL OR activated_by <> created_by)
);
CREATE UNIQUE INDEX config_versions_one_active_uq ON config_versions (is_active) WHERE is_active;

CREATE OR REPLACE FUNCTION config_versions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Isi versi konfigurasi immutable; hanya status aktivasi yang boleh berubah.
  IF NEW.params IS DISTINCT FROM OLD.params OR NEW.version IS DISTINCT FROM OLD.version
     OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.reason_text IS DISTINCT FROM OLD.reason_text THEN
    RAISE EXCEPTION 'config_versions immutable' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER config_versions_guard_trg BEFORE UPDATE ON config_versions FOR EACH ROW EXECUTE FUNCTION config_versions_guard();

CREATE TABLE score_snapshots (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aid_request_id    uuid NOT NULL REFERENCES aid_requests(id),
  evaluated_at      timestamptz NOT NULL,
  config_version_id uuid NOT NULL REFERENCES config_versions(id),
  algorithm_version varchar(20) NOT NULL,
  inputs            jsonb NOT NULL,
  u                 smallint NOT NULL CHECK (u BETWEEN 0 AND 100),
  k                 smallint NOT NULL CHECK (k BETWEEN 0 AND 100),
  l                 smallint NOT NULL CHECK (l BETWEEN 0 AND 100),
  p                 smallint NOT NULL CHECK (p BETWEEN 0 AND 100),
  s_exact           numeric(7,4) NOT NULL,
  s_stored          numeric(4,1) NOT NULL,
  created_reason    snapshot_reason NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX score_snapshots_request_idx ON score_snapshots (aid_request_id, evaluated_at DESC);
CREATE TRIGGER score_snapshots_immutable BEFORE UPDATE OR DELETE ON score_snapshots FOR EACH ROW EXECUTE FUNCTION reject_mutation();

CREATE TABLE candidate_runs (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  direction         candidate_direction NOT NULL,
  donation_id       uuid NULL REFERENCES donations(id),
  aid_request_id    uuid NULL REFERENCES aid_requests(id),
  evaluated_at      timestamptz NOT NULL,
  config_version_id uuid NOT NULL REFERENCES config_versions(id),
  algorithm_version varchar(20) NOT NULL,
  created_by        uuid NOT NULL REFERENCES admin_profiles(account_id),
  valid_until       timestamptz NOT NULL,
  CONSTRAINT candidate_runs_target CHECK ((direction = 'UNTUK_HIBAH' AND donation_id IS NOT NULL) OR (direction = 'UNTUK_PENGAJUAN' AND aid_request_id IS NOT NULL))
);

CREATE TABLE candidate_entries (
  run_id            uuid NOT NULL REFERENCES candidate_runs(id),
  donation_id       uuid NOT NULL REFERENCES donations(id),
  aid_request_id    uuid NOT NULL REFERENCES aid_requests(id),
  rank              integer NULL,
  eligible          boolean NOT NULL,
  failed_filters    text[] NOT NULL DEFAULT '{}',
  distance_km       numeric(7,1) NULL,
  allocation_qty    integer NULL,
  score_snapshot_id uuid NULL REFERENCES score_snapshots(id),
  PRIMARY KEY (run_id, donation_id, aid_request_id)
);

CREATE TABLE matches (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  donation_id          uuid NOT NULL REFERENCES donations(id),
  aid_request_id       uuid NOT NULL REFERENCES aid_requests(id),
  qty_allocated        integer NOT NULL CHECK (qty_allocated > 0),
  candidate_run_id     uuid NOT NULL REFERENCES candidate_runs(id),
  score_snapshot_id    uuid NOT NULL REFERENCES score_snapshots(id),
  chosen_rank          integer NOT NULL CHECK (chosen_rank >= 1),
  selection_reason_ref uuid NULL REFERENCES change_history(id),
  status               match_status NOT NULL DEFAULT 'DICOCOKKAN',
  response_deadline    timestamptz NOT NULL,
  donor_anonymous      boolean NULL,
  donor_label          varchar(60) NULL,
  delivery_method      delivery_method NULL,
  created_by           uuid NOT NULL REFERENCES admin_profiles(account_id),
  decided_at           timestamptz NULL,
  ended_at             timestamptz NULL,
  end_reason           varchar(40) NULL,
  donor_reject_reason  donor_reject_reason NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  version              integer NOT NULL DEFAULT 1,
  CONSTRAINT matches_reason_when_not_recommended CHECK (chosen_rank = 1 OR selection_reason_ref IS NOT NULL)
);
-- I-1: satu matching aktif per hibah dan per pengajuan (pengaman terakhir terhadap alokasi ganda)
CREATE UNIQUE INDEX matches_one_active_per_donation_uq ON matches (donation_id) WHERE status IN ('DICOCOKKAN', 'DISETUJUI_DONATUR');
CREATE UNIQUE INDEX matches_one_active_per_request_uq ON matches (aid_request_id) WHERE status IN ('DICOCOKKAN', 'DISETUJUI_DONATUR');
CREATE INDEX matches_deadline_idx ON matches (status, response_deadline);
CREATE INDEX matches_pair_idx ON matches (donation_id, aid_request_id, status, ended_at);
CREATE TRIGGER matches_updated_at BEFORE UPDATE ON matches FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- =====================================================================
-- Pengiriman (M08, M09)
-- =====================================================================
CREATE TABLE shipments (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id             uuid NOT NULL UNIQUE REFERENCES matches(id),   -- I-2
  method               delivery_method NOT NULL,
  status               shipment_status NOT NULL DEFAULT 'MENUNGGU_RINCIAN',
  m1_mode              m1_mode NULL,
  fee_to_org           boolean NULL,
  fee_declaration_at   timestamptz NULL,
  courier_service_id   uuid NULL REFERENCES courier_services(id),
  booked_by            booked_by NULL,
  booking_ref          varchar(60) NULL,
  tracking_no          varchar(60) NULL,
  courier_name         varchar(100) NULL,
  courier_contact_enc  bytea NULL,
  pickup_schedule      timestamptz NULL,
  eta                  timestamptz NULL,
  approved_fee         numeric(12,0) NULL CHECK (approved_fee >= 0),
  actual_fee           numeric(12,0) NULL CHECK (actual_fee >= 0),
  payment_status       payment_status NULL,
  paid_amount_reported numeric(12,0) NULL CHECK (paid_amount_reported >= 0),
  dispatched_at        timestamptz NULL,
  received_at          timestamptz NULL,
  completed_at         timestamptz NULL,
  qty_received         integer NULL CHECK (qty_received >= 0),
  end_reason_code      varchar(40) NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  version              integer NOT NULL DEFAULT 1
);
CREATE INDEX shipments_status_idx ON shipments (status, updated_at);
CREATE TRIGGER shipments_updated_at BEFORE UPDATE ON shipments FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE shipping_quotes (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id              uuid NOT NULL REFERENCES shipments(id),
  amount                   numeric(12,0) NOT NULL CHECK (amount >= 0),
  courier_service_id       uuid NULL REFERENCES courier_services(id),
  courier_label            varchar(100) NULL,
  payment_mode             payment_mode NOT NULL,
  proposed_by_role         quote_proposer NOT NULL,
  proposed_by              uuid NOT NULL REFERENCES accounts(id),
  status                   quote_status NOT NULL DEFAULT 'DIAJUKAN',
  deadline                 timestamptz NOT NULL,
  supersedes_quote_id      uuid NULL REFERENCES shipping_quotes(id),
  decided_by_membership_id uuid NULL REFERENCES cp_memberships(id),
  decided_at               timestamptz NULL,
  decision_reason_code     varchar(40) NULL,
  created_at               timestamptz NOT NULL DEFAULT now(),
  version                  integer NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX shipping_quotes_one_pending_uq ON shipping_quotes (shipment_id) WHERE status = 'DIAJUKAN';
CREATE UNIQUE INDEX shipping_quotes_one_approved_uq ON shipping_quotes (shipment_id) WHERE status = 'DISETUJUI';
CREATE INDEX shipping_quotes_deadline_idx ON shipping_quotes (status, deadline);

-- I-3: pengiriman berongkir tidak boleh SIAP_DIKIRIM/KURIR_DIPESAN/DIKIRIM tanpa penawaran DISETUJUI ≥ biaya aktual
CREATE OR REPLACE FUNCTION shipments_fee_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  needs_fee boolean;
  approved numeric(12,0);
  courier courier_type;
BEGIN
  IF NEW.status NOT IN ('SIAP_DIKIRIM', 'KURIR_DIPESAN', 'DIKIRIM') THEN
    RETURN NEW;
  END IF;
  IF NEW.method = 'METODE_1' THEN
    needs_fee := COALESCE(NEW.fee_to_org, false);
  ELSE
    SELECT type INTO courier FROM courier_services WHERE id = NEW.courier_service_id;
    needs_fee := NOT (courier = 'RELAWAN' AND COALESCE(NEW.approved_fee, 0) = 0
                      AND NOT EXISTS (SELECT 1 FROM shipping_quotes q WHERE q.shipment_id = NEW.id AND q.status = 'DISETUJUI' AND q.amount > 0));
  END IF;
  IF needs_fee THEN
    SELECT amount INTO approved FROM shipping_quotes WHERE shipment_id = NEW.id AND status = 'DISETUJUI';
    IF approved IS NULL THEN
      RAISE EXCEPTION 'I-3: pengiriman berongkir membutuhkan penawaran DISETUJUI' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.actual_fee IS NOT NULL AND NEW.actual_fee > approved THEN
      RAISE EXCEPTION 'I-3: biaya aktual melebihi biaya disetujui' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER shipments_fee_guard_trg BEFORE INSERT OR UPDATE ON shipments FOR EACH ROW EXECUTE FUNCTION shipments_fee_guard();

CREATE TABLE shipment_proofs (
  shipment_id uuid NOT NULL REFERENCES shipments(id),
  file_id     uuid NOT NULL,
  kind        file_kind NOT NULL,
  PRIMARY KEY (shipment_id, file_id)
);

CREATE TABLE receipt_confirmations (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id                uuid NOT NULL UNIQUE REFERENCES shipments(id),
  confirmed_by_membership_id uuid NULL REFERENCES cp_memberships(id),
  qty_ok                     boolean NOT NULL,
  fit_ok                     boolean NOT NULL,
  qty_received               integer NOT NULL CHECK (qty_received >= 0),
  rating                     smallint NULL CHECK (rating BETWEEN 1 AND 5),
  prayer_text                varchar(300) NULL,
  prayer_public              boolean NOT NULL DEFAULT false,
  created_at                 timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE reports (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type                report_type NOT NULL,
  subject_type        varchar(30) NOT NULL,
  subject_id          uuid NOT NULL,
  reporter_account_id uuid NULL REFERENCES accounts(id),
  body_ref            uuid NOT NULL REFERENCES change_history(id),
  amount_reported     numeric(12,0) NULL,
  status              report_status NOT NULL DEFAULT 'TERBUKA',
  resolution_code     varchar(40) NULL,
  resolved_by         uuid NULL REFERENCES admin_profiles(account_id),
  resolved_at         timestamptz NULL,
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reports_subject_idx ON reports (subject_type, subject_id, status);

-- =====================================================================
-- Riwayat status (FR-017)
-- =====================================================================
CREATE TABLE status_transitions (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  object_type      varchar(30) NOT NULL,
  object_id        uuid NOT NULL,
  from_status      varchar(40) NULL,
  to_status        varchar(40) NOT NULL,
  transition_code  varchar(20) NOT NULL,
  actor_kind       actor_kind NOT NULL,
  actor_account_id uuid NULL REFERENCES accounts(id),
  at               timestamptz NOT NULL DEFAULT now(),
  reason_code      varchar(40) NULL
);
CREATE INDEX status_transitions_object_idx ON status_transitions (object_type, object_id, at);

-- =====================================================================
-- Berkas (M12)
-- =====================================================================
CREATE TABLE files (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_account_id uuid NOT NULL REFERENCES accounts(id),
  subject_type     file_subject NOT NULL,
  subject_id       uuid NOT NULL,
  kind             file_kind NOT NULL,
  sensitivity      file_sensitivity NOT NULL,
  storage_key      varchar(200) NULL UNIQUE,
  content_type     varchar(60) NOT NULL,
  size_bytes       integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
  sha256           bytea NULL,
  encryption       file_encryption NOT NULL,
  wrapped_dek      bytea NULL,
  status           file_status NOT NULL DEFAULT 'MENUNGGU_UNGGAH',
  retention_until  timestamptz NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz NULL
);
CREATE INDEX files_retention_idx ON files (status, retention_until);
CREATE INDEX files_subject_idx ON files (subject_type, subject_id, kind, status);

-- =====================================================================
-- Audit (M13): append-only, hash chain, pseudonim
-- =====================================================================
CREATE TABLE pseudonyms (
  pseudonym  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL UNIQUE REFERENCES accounts(id)
);

CREATE TABLE audit_log (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at              timestamptz NOT NULL DEFAULT now(),
  actor_pseudonym uuid NULL,
  actor_role      audit_actor_role NOT NULL,
  action_code     varchar(50) NOT NULL,
  object_type     varchar(30) NOT NULL,
  object_ref      uuid NULL,
  old_status      varchar(40) NULL,
  new_status      varchar(40) NULL,
  reason_code     varchar(40) NULL,
  request_id      varchar(64) NULL,
  change_ref      uuid NULL,
  change_hash     bytea NULL,
  prev_hash       bytea NOT NULL,
  hash            bytea NOT NULL
);
CREATE INDEX audit_log_object_idx ON audit_log (object_type, object_ref, at);
CREATE INDEX audit_log_action_idx ON audit_log (action_code, at);
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION reject_mutation();
-- TRUNCATE juga ditolak
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();

CREATE TABLE audit_checkpoints (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  last_audit_id bigint NOT NULL,
  chain_hash    bytea NOT NULL,
  segment_year  integer NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- =====================================================================
-- Privasi (M16)
-- =====================================================================
CREATE TABLE legal_holds (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_type legal_hold_subject NOT NULL,
  subject_id   uuid NOT NULL,
  reason_code  varchar(40) NOT NULL,
  reason_ref   uuid NOT NULL REFERENCES change_history(id),
  placed_by    uuid NOT NULL REFERENCES admin_profiles(account_id),
  placed_at    timestamptz NOT NULL DEFAULT now(),
  review_by    date NOT NULL,
  status       legal_hold_status NOT NULL DEFAULT 'AKTIF',
  released_by  uuid NULL REFERENCES admin_profiles(account_id),
  released_at  timestamptz NULL,
  version      integer NOT NULL DEFAULT 1,
  CONSTRAINT legal_holds_review_window CHECK (review_by <= (placed_at::date + 90))
);
CREATE INDEX legal_holds_active_idx ON legal_holds (subject_type, subject_id) WHERE status = 'AKTIF';

CREATE TABLE erasure_ledger (
  account_id uuid PRIMARY KEY,
  erased_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE retention_runs (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  started_at         timestamptz NOT NULL DEFAULT now(),
  finished_at        timestamptz NULL,
  items_deleted      integer NOT NULL DEFAULT 0,
  items_skipped_hold integer NOT NULL DEFAULT 0,
  errors             integer NOT NULL DEFAULT 0
);

-- =====================================================================
-- Notifikasi & platform
-- =====================================================================
CREATE TABLE outbox_events (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  type           varchar(60) NOT NULL,
  aggregate_type varchar(30) NOT NULL,
  aggregate_id   uuid NOT NULL,
  payload        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at     timestamptz NOT NULL DEFAULT now(),
  processed_at   timestamptz NULL,
  attempts       smallint NOT NULL DEFAULT 0,
  last_error     varchar(200) NULL
);
CREATE INDEX outbox_events_pending_idx ON outbox_events (id) WHERE processed_at IS NULL;

CREATE TABLE notifications (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id      uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  outbox_event_id bigint NULL REFERENCES outbox_events(id),
  event_code      varchar(60) NOT NULL,
  title           varchar(120) NOT NULL,
  body            varchar(500) NOT NULL,
  link_type       varchar(30) NULL,
  link_id         uuid NULL,
  channel         notification_channel NOT NULL,
  status          notification_status NOT NULL DEFAULT 'ANTRE',
  attempts        smallint NOT NULL DEFAULT 0,
  last_error_code varchar(40) NULL,
  read_at         timestamptz NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (outbox_event_id, account_id, channel)
);
CREATE INDEX notifications_account_idx ON notifications (account_id, created_at DESC);

CREATE TABLE idempotency_keys (
  account_id      uuid NOT NULL,
  key             varchar(80) NOT NULL,
  endpoint        varchar(200) NOT NULL,
  request_hash    bytea NOT NULL,
  response_status smallint NULL,
  response_body   jsonb NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL,
  PRIMARY KEY (account_id, key)
);
CREATE INDEX idempotency_keys_expiry_idx ON idempotency_keys (expires_at);

CREATE TABLE rate_limit_buckets (
  key          varchar(160) PRIMARY KEY,
  window_start timestamptz NOT NULL,
  count        integer NOT NULL
);

CREATE TABLE support_partners (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name             varchar(150) NOT NULL,
  status           partner_status NOT NULL DEFAULT 'MENUNGGU_VERIFIKASI',
  legal_doc_file_id uuid NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE volunteers (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        varchar(100) NOT NULL,
  contact_enc bytea NULL,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);
