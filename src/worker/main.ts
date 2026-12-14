/**
 * Proses worker terpisah (direkomendasikan untuk production): `npm run worker` / `npm run worker:prod`.
 * Tanpa server HTTP; hanya konteks aplikasi Nest + pg-boss.
 */
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { loadEnv } from '../config/env';
import { loadDotEnv } from '../config/load-dotenv';
import { startWorker } from './worker';

async function main(): Promise<void> {
  loadDotEnv();
  const env = loadEnv();
  const app = await NestFactory.createApplicationContext(AppModule.forRoot(env), { logger: ['log', 'error', 'warn'] });
  const boss = await startWorker(app, env);
  const log = new Logger('WorkerMain');
  const shutdown = async (signal: string) => {
    log.log(`${signal} diterima, menghentikan worker…`);
    await boss.stop({ graceful: true, timeout: 30_000 }).catch(() => undefined);
    await app.close();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
