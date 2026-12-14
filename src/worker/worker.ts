import { INestApplicationContext, Logger } from '@nestjs/common';
import PgBoss from 'pg-boss';
import type { Env } from '../config/env';
import { JOB_DEFINITIONS, JobsService } from '../modules/jobs/jobs.service';

const log = new Logger('Worker');

/**
 * Worker pg-boss (TD-11): menjadwalkan job state machine §10 (cron, zona Asia/Jakarta) dan memprosesnya.
 * pg-boss menjamin satu jadwal per job walau ada beberapa worker; logika job sendiri idempoten (cek ulang di dalam kunci).
 */
export async function startWorker(app: INestApplicationContext, env: Env): Promise<PgBoss> {
  const boss = new PgBoss({
    host: env.DATABASE_HOST,
    port: env.DATABASE_PORT,
    database: env.DATABASE_NAME,
    user: env.DATABASE_USER,
    password: env.DATABASE_PASSWORD,
    ssl: env.DATABASE_SSL ? { rejectUnauthorized: true } : undefined,
    schema: 'pgboss',
    application_name: 'asa-kita-worker',
  });
  boss.on('error', (e) => log.error(`pg-boss: ${e.message}`));
  await boss.start();
  const jobs = app.get(JobsService);
  for (const def of JOB_DEFINITIONS) {
    await boss.createQueue(def.name);
    await boss.schedule(def.name, def.cron, {}, { tz: 'Asia/Jakarta' });
    await boss.work(def.name, async () => {
      const started = Date.now();
      const r = await def.run(jobs);
      if (r.processed > 0) log.log(`${def.name}: ${JSON.stringify(r)} (${Date.now() - started} ms)`);
    });
  }
  log.log(`Worker aktif: ${JOB_DEFINITIONS.map((d) => `${d.name} [${d.cron}]`).join(', ')}`);
  return boss;
}
