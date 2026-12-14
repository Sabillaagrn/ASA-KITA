/**
 * Katalog error API. `code` stabil (bahasa Inggris) untuk dipakai FE; `message` default bahasa Indonesia santun.
 * Sumber: Task 04 kontrak API §1.1 + tambahan implementasi (ditandai *).
 */
export const ERROR_CATALOG = {
  VALIDATION_ERROR: { status: 400, message: 'Data yang dikirim tidak valid.' },
  IDEMPOTENCY_KEY_REQUIRED: { status: 400, message: 'Header Idempotency-Key wajib untuk permintaan ini.' }, // *
  UNAUTHENTICATED: { status: 401, message: 'Silakan masuk terlebih dahulu.' },
  SESSION_EXPIRED: { status: 401, message: 'Sesi Anda telah berakhir. Silakan masuk kembali.' },
  INVALID_CREDENTIALS: { status: 401, message: 'No. WA atau kata sandi salah.' }, // *
  FORBIDDEN: { status: 403, message: 'Anda tidak memiliki akses untuk tindakan ini.' },
  PERMISSION_REQUIRED: { status: 403, message: 'Tindakan ini memerlukan izin tambahan.' },
  ROLE_REQUIRED: { status: 403, message: 'Pilih peran yang sesuai untuk tindakan ini.' }, // *
  CONFLICT_OF_INTEREST: { status: 403, message: 'Anda terkait dengan objek ini sehingga tidak dapat memprosesnya.' },
  STEP_UP_REQUIRED: { status: 403, message: 'Verifikasi tambahan (OTP) diperlukan.' },
  CSRF_TOKEN_INVALID: { status: 403, message: 'Token keamanan tidak valid. Muat ulang halaman.' }, // *
  NOT_FOUND: { status: 404, message: 'Data tidak ditemukan.' },
  VERSION_CONFLICT: { status: 409, message: 'Data telah diubah oleh pihak lain. Muat ulang lalu coba lagi.' },
  TRANSITION_NOT_ALLOWED: { status: 409, message: 'Tindakan ini tidak dapat dilakukan pada status saat ini.' },
  ALREADY_DECIDED: { status: 409, message: 'Data ini sudah diputuskan sebelumnya.' },
  ACTIVE_MATCH_EXISTS: { status: 409, message: 'Hibah atau pengajuan ini sudah memiliki matching aktif. Muat ulang kandidat.' },
  QUOTA_EXCEEDED: { status: 409, message: 'Kuota pengajuan aktif organisasi sudah penuh.' },
  DUPLICATE: { status: 409, message: 'Data sudah terdaftar.' },
  ALREADY_CP: { status: 409, message: 'Akun ini sudah menjadi CP aktif di organisasi lain.' },
  ACTIVE_TRANSACTIONS: { status: 409, message: 'Masih ada transaksi berjalan.' },
  PRIMARY_CP_TRANSFER_REQUIRED: { status: 409, message: 'Alihkan peran CP Utama terlebih dahulu.' },
  FIELDS_LOCKED: { status: 409, message: 'Data inti terkunci selama proses penyaluran.' },
  ADDRESS_LOCKED_ACTIVE_SHIPMENT: { status: 409, message: 'Alamat tidak dapat diubah selama ada pengiriman berjalan.' },
  ALREADY_DISPATCHED: { status: 409, message: 'Barang sudah dikirim sehingga tidak dapat dibatalkan.' },
  IDEMPOTENCY_IN_PROGRESS: { status: 409, message: 'Permintaan yang sama sedang diproses.' }, // *
  APPEAL_EXISTS: { status: 409, message: 'Banding untuk keputusan ini sudah diajukan.' },
  MIN_ADMINS_REQUIRED: { status: 409, message: 'Tindakan ini menyisakan kurang dari 2 Admin pengelola.' }, // *
  OTP_EXPIRED: { status: 410, message: 'Kode OTP sudah kedaluwarsa. Minta kode baru.' },
  URL_EXPIRED: { status: 410, message: 'Tautan sudah kedaluwarsa.' },
  CANDIDATE_RUN_STALE: { status: 410, message: 'Daftar kandidat sudah lebih dari 15 menit. Hitung ulang kandidat.' },
  DEADLINE_PASSED: { status: 410, message: 'Batas waktu sudah lewat.' }, // *
  INVITATION_EXPIRED: { status: 410, message: 'Undangan sudah kedaluwarsa.' }, // *
  PAYLOAD_TOO_LARGE: { status: 413, message: 'Ukuran berkas melebihi 5 MB.' },
  UNSUPPORTED_MEDIA_TYPE: { status: 415, message: 'Jenis berkas tidak didukung (hanya JPEG, PNG, PDF).' },
  IDEMPOTENCY_KEY_REUSED: { status: 422, message: 'Idempotency-Key sudah dipakai untuk permintaan yang berbeda.' }, // *
  CHECKLIST_INCOMPLETE: { status: 422, message: 'Butir wajib daftar periksa belum lolos semuanya.' },
  BUSINESS_RULE_VIOLATION: { status: 422, message: 'Permintaan melanggar aturan bisnis.' },
  EVIDENCE_REQUIRED: { status: 422, message: 'Bukti yang diwajibkan belum lengkap.' },
  PRIMARY_CP_NOT_VERIFIED: { status: 422, message: 'CP Utama organisasi belum terverifikasi.' },
  BLOCKED_WORDS: { status: 422, message: 'Teks memuat kata yang tidak diperbolehkan. Mohon perbaiki.' },
  FEE_DECLARATION_REQUIRED: { status: 422, message: 'Pernyataan ongkir bagi organisasi wajib diisi.' },
  OTP_INVALID: { status: 422, message: 'Kode OTP salah.' }, // *
  ACCOUNT_LOCKED: { status: 423, message: 'Akun dikunci sementara. Coba lagi nanti.' },
  LEGAL_HOLD_ACTIVE: { status: 423, message: 'Data sedang dalam penahanan hukum.' },
  SHIPMENT_ON_HOLD: { status: 423, message: 'Pengiriman sedang ditahan Admin.' },
  RATE_LIMITED: { status: 429, message: 'Terlalu banyak permintaan. Coba lagi beberapa saat lagi.' },
  INTERNAL_ERROR: { status: 500, message: 'Terjadi kesalahan pada server. Silakan coba lagi.' },
  SERVICE_UNAVAILABLE: { status: 503, message: 'Layanan sedang tidak tersedia.' },
} as const;

export type ErrorCode = keyof typeof ERROR_CATALOG;
