import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { Kysely, PostgresDialect, Transaction, sql } from 'kysely';
import { Pool } from 'pg';
import { ENV, Env } from '../config/env';
import type { DB } from './db.types';
import { createPool } from './pg-pool';

export type Db = Kysely<DB>;
export type Tx = Transaction<DB>;

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  readonly pool: Pool;
  readonly db: Db;

  constructor(@Inject(ENV) env: Env) {
    this.pool = createPool(env);
    this.db = new Kysely<DB>({ dialect: new PostgresDialect({ pool: this.pool }) });
  }

  /** Unit of Work: semua perubahan status lintas objek dalam satu transaksi (READ COMMITTED). */
  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.transaction().execute(fn);
  }

  async ping(): Promise<boolean> {
    await sql`select 1`.execute(this.db);
    return true;
  }

  async onModuleDestroy(): Promise<void> {
    await this.db.destroy();
  }
}
