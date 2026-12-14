/**
 * Runner migrasi SQL eksplisit (TD-04).
 *   npm run migration:latest   — terapkan migrasi yang belum dijalankan
 *   npm run migration:status   — tampilkan status
 *   npm run migration:reset    — HAPUS skema & terapkan ulang (hanya development/test)
 * Setiap berkas dijalankan dalam satu transaksi; checksum dicatat agar berkas yang sudah
 * diterapkan tidak diubah diam-diam.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Pool } from 'pg';
import { loadDotEnv } from '../src/config/load-dotenv';
import { createPool } from '../src/database/pg-pool';

const MIGRATIONS_DIR = join(__dirname, '..', 'database', 'migrations').replace(`${join('dist', 'database')}`, 'database');

function migrationsDir(): string {
  // Berjalan dari ts-node (scripts/) maupun dari dist/scripts.
  const candidates = [join(__dirname, '..', 'database', 'migrations'), join(__dirname, '..', '..', 'database', 'migrations')];
  for (const c of candidates) {
    try {
      readdirSync(c);
      return c;
    } catch {
      /* coba berikutnya */
    }
  }
  return MIGRATIONS_DIR;
}

export async function ensureTable(pool: Pool): Promise<void> {
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name varchar(200) PRIMARY KEY,
    checksum char(64) NOT NULL,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
}

export async function migrateLatest(pool: Pool, log: (m: string) => void = console.log): Promise<string[]> {
  await ensureTable(pool);
  const dir = migrationsDir();
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const applied = new Map<string, string>(
    (await pool.query<{ name: string; checksum: string }>('SELECT name, checksum FROM schema_migrations')).rows.map((r) => [r.name, r.checksum]),
  );
  const done: string[] = [];
  for (const file of files) {
    const sql = readFileSync(join(dir, file), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    if (applied.has(file)) {
      if (applied.get(file) !== checksum) {
        throw new Error(`Migrasi ${file} sudah diterapkan tetapi isinya berubah. Buat migrasi baru, jangan ubah yang lama.`);
      }
      continue;
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)', [file, checksum]);
      await client.query('COMMIT');
      log(`✓ ${file}`);
      done.push(file);
    } catch (e) {
      await client.query('ROLLBACK');
      throw new Error(`Migrasi ${file} gagal: ${(e as Error).message}`);
    } finally {
      client.release();
    }
  }
  if (done.length === 0) log('Tidak ada migrasi baru.');
  return done;
}

export async function resetSchema(pool: Pool): Promise<void> {
  const env = process.env.NODE_ENV ?? 'development';
  if (!['development', 'test'].includes(env)) throw new Error('migration:reset hanya untuk development/test');
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await pool.query('DROP SCHEMA IF EXISTS pgboss CASCADE;');
}

async function main(): Promise<void> {
  loadDotEnv();
  const cmd = process.argv[2] ?? 'latest';
  const pool = createPool({
    DATABASE_HOST: process.env.DATABASE_HOST ?? 'localhost',
    DATABASE_PORT: Number(process.env.DATABASE_PORT ?? 5432),
    DATABASE_NAME: process.env.DATABASE_NAME ?? 'asa_kita',
    DATABASE_USER: process.env.DATABASE_USER ?? 'asa_kita',
    DATABASE_PASSWORD: process.env.DATABASE_PASSWORD ?? '',
    DATABASE_SSL: process.env.DATABASE_SSL === 'true',
    DATABASE_POOL_MAX: 2,
  });
  try {
    if (cmd === 'reset') {
      await resetSchema(pool);
      console.log('Skema dihapus.');
      await migrateLatest(pool);
    } else if (cmd === 'status') {
      await ensureTable(pool);
      const rows = (await pool.query('SELECT name, applied_at FROM schema_migrations ORDER BY name')).rows;
      const files = readdirSync(migrationsDir()).filter((f) => f.endsWith('.sql')).sort();
      for (const f of files) {
        const r = rows.find((x) => x.name === f);
        console.log(`${r ? '✓' : '·'} ${f}${r ? `  (${new Date(r.applied_at).toISOString()})` : '  (belum)'}`);
      }
    } else {
      await migrateLatest(pool);
    }
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
