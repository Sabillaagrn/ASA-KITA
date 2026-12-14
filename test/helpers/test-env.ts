/**
 * Environment untuk test integration/e2e. Dijalankan sebelum setiap suite (setupFiles).
 * - DB SELALU database test terpisah (default asa_kita_test, wajib berakhiran _test).
 * - Kunci kriptografi test dibangkitkan acak per proses bila tidak disediakan (tidak ada rahasia tertanam).
 */
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadDotEnv } from '../../src/config/load-dotenv';

process.env.NODE_ENV = 'test';
process.env.DATABASE_NAME = process.env.TEST_DATABASE_NAME ?? 'asa_kita_test';
process.env.LOG_LEVEL = 'error';
process.env.RATE_LIMIT_MAX = '100000';
process.env.WORKER_ENABLED_IN_API = 'false';
process.env.ADMIN_STEP_UP_REQUIRED = 'true';
process.env.WHATSAPP_PROVIDER = 'mock';
process.env.STORAGE_DRIVER = 'local';
process.env.STORAGE_LOCAL_DIR = join(tmpdir(), `asa-kita-test-storage-${process.pid}`);
process.env.PILOT_BBOX = '-7.10,107.45,-6.75,107.85';
loadDotEnv();
for (const k of ['SESSION_SECRET', 'ENCRYPTION_KEY', 'HMAC_KEY']) {
  if (!process.env[k] || !/^[0-9a-fA-F]{64}$/.test(process.env[k]!)) process.env[k] = randomBytes(32).toString('hex');
}
if (!process.env.DATABASE_NAME.endsWith('_test')) throw new Error(`DATABASE_NAME test harus berakhiran _test (sekarang ${process.env.DATABASE_NAME})`);
