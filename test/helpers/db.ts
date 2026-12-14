import { Kysely, PostgresDialect } from 'kysely';
import { Pool } from 'pg';
import { migrateLatest, resetSchema } from '../../scripts/migrate';
import { seedReferenceData } from '../../scripts/seed/reference';
import type { DB } from '../../src/database/db.types';
import { createPool } from '../../src/database/pg-pool';

function poolFor(database: string, max = 2): Pool {
  return createPool({
    DATABASE_HOST: process.env.DATABASE_HOST ?? 'localhost',
    DATABASE_PORT: Number(process.env.DATABASE_PORT ?? 5432),
    DATABASE_NAME: database,
    DATABASE_USER: process.env.DATABASE_USER ?? 'asa_kita',
    DATABASE_PASSWORD: process.env.DATABASE_PASSWORD ?? '',
    DATABASE_SSL: process.env.DATABASE_SSL === 'true',
    DATABASE_POOL_MAX: max,
  });
}

/** Buat DB test bila belum ada, lalu migrate reset + latest + data referensi DUMMY. Dipanggil sekali per suite. */
export async function resetTestDatabase(): Promise<void> {
  const name = process.env.DATABASE_NAME!;
  if (!name.endsWith('_test')) throw new Error('Menolak reset: DATABASE_NAME bukan database test');
  const admin = poolFor('postgres', 1);
  try {
    const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (exists.rowCount === 0) await admin.query(`CREATE DATABASE "${name.replace(/"/g, '')}"`);
  } finally {
    await admin.end();
  }
  const pool = poolFor(name);
  try {
    await resetSchema(pool);
    await migrateLatest(pool, () => undefined);
    const db = new Kysely<DB>({ dialect: new PostgresDialect({ pool }) });
    await seedReferenceData(db);
  } finally {
    await pool.end();
  }
}
