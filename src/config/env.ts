import { z } from 'zod';

/**
 * Validasi environment. Aplikasi menolak start bila variabel wajib tidak ada atau tidak aman.
 * Nilai rahasia TIDAK pernah memiliki default di kode.
 */
const hex32 = z
  .string()
  .regex(/^[0-9a-fA-F]{64}$/, 'harus 32 byte dalam hex (64 karakter). Buat dengan: openssl rand -hex 32');

const bool = z
  .union([z.boolean(), z.string()])
  .transform((v) => (typeof v === 'boolean' ? v : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())));

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
    APP_PORT: z.coerce.number().int().positive().default(3000),
    APP_URL: z.string().url().default('http://localhost:3000'),
    // Origin aplikasi web (FE) untuk tautan yang dikirim ke pengguna, mis. undangan CP. Kosong = APP_URL.
    PUBLIC_WEB_URL: z.string().url().optional(),
    CORS_ORIGINS: z.string().default('http://localhost:5173'),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),

    DATABASE_HOST: z.string().default('localhost'),
    DATABASE_PORT: z.coerce.number().int().default(5432),
    DATABASE_NAME: z.string().default('asa_kita'),
    DATABASE_USER: z.string().default('asa_kita'),
    DATABASE_PASSWORD: z.string().min(1, 'DATABASE_PASSWORD wajib diisi'),
    DATABASE_SSL: bool.default(false),
    DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),

    SESSION_SECRET: hex32,
    ENCRYPTION_KEY: hex32,
    HMAC_KEY: hex32,
    SESSION_COOKIE_NAME: z.string().default('asa_session'),
    COOKIE_SECURE: bool.default(false),

    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    STORAGE_LOCAL_DIR: z.string().default('./storage'),
    STORAGE_ENDPOINT: z.string().optional().default(''),
    STORAGE_REGION: z.string().default('us-east-1'),
    STORAGE_BUCKET: z.string().optional().default(''),
    STORAGE_ACCESS_KEY: z.string().optional().default(''),
    STORAGE_SECRET_KEY: z.string().optional().default(''),
    STORAGE_FORCE_PATH_STYLE: bool.default(true),

    WHATSAPP_PROVIDER: z.enum(['mock']).default('mock'),
    // DEMO saja: buka kotak masuk WA simulasi (GET /dev/otp-outbox) di luar development, mis. staging
    // untuk uji coba publik. Siapa pun bisa membaca OTP terakhir, jadi hanya untuk data contoh. Ditolak di production.
    DEMO_OTP_INBOX: bool.default(false),
    COURIER_PROVIDER: z.enum(['mock', 'manual']).default('manual'),

    OTP_DIGITS_DEFAULT: z.coerce.number().int().min(4).max(8).default(4),
    OTP_DIGITS_ADMIN: z.coerce.number().int().min(4).max(8).default(4),
    ADMIN_STEP_UP_REQUIRED: bool.default(true),
    CONSENT_VERSION: z.string().default('2026-12-v1'),

    RATE_LIMIT_TTL_SECONDS: z.coerce.number().int().positive().default(60),
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(120),

    WORKER_ENABLED_IN_API: bool.default(false),
    // Terapkan migrasi SQL yang belum jalan sebelum API menerima request (untuk hosting tanpa langkah pre-deploy).
    RUN_MIGRATIONS_ON_START: bool.default(false),
    PILOT_BBOX: z.string().default('-7.10,107.45,-6.75,107.85'),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      if (env.WHATSAPP_PROVIDER === 'mock') {
        ctx.addIssue({ code: 'custom', path: ['WHATSAPP_PROVIDER'], message: 'mock tidak boleh di production (PD-04)' });
      }
      if (env.STORAGE_DRIVER === 'local') {
        ctx.addIssue({ code: 'custom', path: ['STORAGE_DRIVER'], message: 'local tidak boleh di production (PD-05)' });
      }
      if (env.DEMO_OTP_INBOX) {
        ctx.addIssue({ code: 'custom', path: ['DEMO_OTP_INBOX'], message: 'kotak OTP demo tidak boleh di production' });
      }
      if (!env.COOKIE_SECURE) {
        ctx.addIssue({ code: 'custom', path: ['COOKIE_SECURE'], message: 'wajib true di production' });
      }
    }
    if (env.STORAGE_DRIVER === 's3' && (!env.STORAGE_BUCKET || !env.STORAGE_ACCESS_KEY || !env.STORAGE_SECRET_KEY)) {
      ctx.addIssue({ code: 'custom', path: ['STORAGE_BUCKET'], message: 'STORAGE_* wajib untuk driver s3' });
    }
    if (env.SESSION_SECRET === env.ENCRYPTION_KEY || env.ENCRYPTION_KEY === env.HMAC_KEY) {
      ctx.addIssue({ code: 'custom', path: ['ENCRYPTION_KEY'], message: 'kunci harus berbeda satu sama lain' });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  // Platform seperti Railway memberi port lewat PORT; APP_PORT tetap diutamakan bila diisi.
  const parsed = envSchema.safeParse({ ...source, APP_PORT: source.APP_PORT ?? source.PORT });
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Konfigurasi environment tidak valid:\n${issues}`);
  }
  return parsed.data;
}

export const ENV = Symbol('ENV');
