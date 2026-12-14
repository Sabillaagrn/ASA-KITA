import { Pool, types } from 'pg';
import type { Env } from '../config/env';

// numeric/decimal dikembalikan sebagai string (tidak pernah float) — NFR-029.
types.setTypeParser(types.builtins.NUMERIC, (v) => v);
// bigint (int8) → string agar aman untuk id audit; count(*) dikonversi eksplisit di query.
types.setTypeParser(types.builtins.INT8, (v) => v);
// date (tanpa jam) → string 'YYYY-MM-DD' agar tidak bergeser zona waktu (mis. WIB → hari sebelumnya di UTC).
types.setTypeParser(types.builtins.DATE, (v) => v);

export function createPool(env: Pick<Env, 'DATABASE_HOST' | 'DATABASE_PORT' | 'DATABASE_NAME' | 'DATABASE_USER' | 'DATABASE_PASSWORD' | 'DATABASE_SSL' | 'DATABASE_POOL_MAX'>): Pool {
  return new Pool({
    host: env.DATABASE_HOST,
    port: env.DATABASE_PORT,
    database: env.DATABASE_NAME,
    user: env.DATABASE_USER,
    password: env.DATABASE_PASSWORD,
    ssl: env.DATABASE_SSL ? { rejectUnauthorized: true } : undefined,
    max: env.DATABASE_POOL_MAX,
    application_name: 'asa-kita-backend',
  });
}
