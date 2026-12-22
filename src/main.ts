import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { createApp } from './bootstrap';
import { loadEnv } from './config/env';
import { loadDotEnv } from './config/load-dotenv';
import { startWorker } from './worker/worker';

async function main(): Promise<void> {
  loadDotEnv();
  const env = loadEnv();
  const app = await createApp(env);
  app.enableShutdownHooks();
  await app.listen(env.APP_PORT);
  const log = new Logger('Bootstrap');
  log.log(`ASA KITA API berjalan di ${env.APP_URL}/api/v1 — Swagger: ${env.APP_URL}/docs`);
  if (env.DEMO_OTP_INBOX && env.NODE_ENV !== 'development') {
    log.warn('DEMO_OTP_INBOX=true: kode OTP terbaca publik di /api/v1/dev/otp-outbox. Pakai hanya dengan data contoh.');
  }
  if (env.WORKER_ENABLED_IN_API) {
    await startWorker(app, env);
    log.log('Worker job terjadwal berjalan di proses API (WORKER_ENABLED_IN_API=true).');
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
