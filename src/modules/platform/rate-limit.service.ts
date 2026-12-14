import { Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { DatabaseService } from '../../database/database.service';
import { Clock } from '../../infrastructure/clock/clock';
import { AppError } from '../../common/errors/app-error';

/** Rate limit berbasis tabel PostgreSQL (TD-19) untuk login, OTP, reset sandi (per nomor & per IP). */
@Injectable()
export class RateLimitService {
  constructor(
    private readonly database: DatabaseService,
    private readonly clock: Clock,
  ) {}

  async hit(key: string, windowMs: number, max: number): Promise<void> {
    const now = this.clock.now();
    const windowStartCutoff = new Date(now.getTime() - windowMs);
    const { rows } = await sql<{ count: number; window_start: Date }>`
      INSERT INTO rate_limit_buckets (key, window_start, count) VALUES (${key}, ${now}, 1)
      ON CONFLICT (key) DO UPDATE SET
        count = CASE WHEN rate_limit_buckets.window_start < ${windowStartCutoff} THEN 1 ELSE rate_limit_buckets.count + 1 END,
        window_start = CASE WHEN rate_limit_buckets.window_start < ${windowStartCutoff} THEN ${now} ELSE rate_limit_buckets.window_start END
      RETURNING count, window_start`.execute(this.database.db);
    const r = rows[0];
    if (r.count > max) {
      const retryAfter = Math.max(1, Math.ceil((r.window_start.getTime() + windowMs - now.getTime()) / 1000));
      throw new AppError('RATE_LIMITED', undefined, { retryAfterSeconds: retryAfter }, { 'Retry-After': String(retryAfter) });
    }
  }
}
