-- ASA KITA — migrasi 0003: permintaan unggah ulang & penggantian bukti pengiriman (FR-048)
-- Admin meminta pengunggah mengganti foto bukti (buram, ada wajah, tidak sesuai). Bukti lama TIDAK dihapus:
-- barisnya ditandai `replaced_*` agar jejak audit tetap utuh; bukti aktif = replaced_by_file_id IS NULL.

ALTER TABLE shipment_proofs
  ADD COLUMN reupload_requested_at timestamptz,
  ADD COLUMN reupload_reason       text CHECK (reupload_reason IS NULL OR char_length(reupload_reason) BETWEEN 5 AND 300),
  ADD COLUMN replaced_by_file_id   uuid,
  ADD COLUMN replaced_at           timestamptz,
  ADD CONSTRAINT shipment_proofs_replaced_pair CHECK ((replaced_by_file_id IS NULL) = (replaced_at IS NULL));
