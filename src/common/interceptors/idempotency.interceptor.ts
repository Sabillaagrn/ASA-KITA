import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createHash } from 'node:crypto';
import { Observable, from, of, throwError } from 'rxjs';
import { catchError, mergeMap } from 'rxjs/operators';
import { DatabaseService } from '../../database/database.service';
import { Clock, DAY, addMs } from '../../infrastructure/clock/clock';
import { IS_PUBLIC, SKIP_IDEMPOTENCY } from '../decorators/auth.decorator';
import { AppError } from '../errors/app-error';
import type { AppRequest } from '../request-context';

/**
 * Idempotency-Key wajib untuk POST terautentikasi (NFR-026, Task 04 §1).
 * - Respons SUKSES disimpan 24 jam; permintaan ulang dengan key & body sama mengembalikan respons tersimpan
 *   (header Idempotent-Replayed: true).
 * - Key sama dengan body berbeda → 422 IDEMPOTENCY_KEY_REUSED.
 * - Permintaan gagal tidak disimpan sehingga dapat diulang dengan key yang sama.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly database: DatabaseService,
    private readonly clock: Clock,
  ) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest<AppRequest>();
    const res = ctx.switchToHttp().getResponse();
    const skip =
      req.method !== 'POST' ||
      !req.actor ||
      this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]) ||
      this.reflector.getAllAndOverride<boolean>(SKIP_IDEMPOTENCY, [ctx.getHandler(), ctx.getClass()]);
    if (skip) return next.handle();

    const key = req.header('idempotency-key');
    if (!key || !/^[A-Za-z0-9_-]{8,80}$/.test(key)) {
      return throwError(() => new AppError('IDEMPOTENCY_KEY_REQUIRED'));
    }
    const accountId = req.actor!.accountId;
    const endpoint = `${req.method} ${req.route?.path ?? req.path}`;
    const requestHash = createHash('sha256').update(endpoint).update(req.originalUrl).update(JSON.stringify(req.body ?? {})).digest();
    const db = this.database.db;

    return from(
      (async () => {
        const now = this.clock.now();
        await db.deleteFrom('idempotency_keys').where('account_id', '=', accountId).where('key', '=', key).where('expires_at', '<', now).execute();
        const inserted = await db
          .insertInto('idempotency_keys')
          .values({ account_id: accountId, key, endpoint, request_hash: requestHash, expires_at: addMs(now, DAY) })
          .onConflict((oc) => oc.columns(['account_id', 'key']).doNothing())
          .returning('key')
          .executeTakeFirst();
        if (inserted) return { replay: null as null | { status: number; body: unknown } };
        const existing = await db.selectFrom('idempotency_keys').selectAll().where('account_id', '=', accountId).where('key', '=', key).executeTakeFirstOrThrow();
        if (!existing.request_hash.equals(requestHash)) throw new AppError('IDEMPOTENCY_KEY_REUSED');
        if (existing.response_status === null) throw new AppError('IDEMPOTENCY_IN_PROGRESS');
        return { replay: { status: existing.response_status, body: existing.response_body } };
      })(),
    ).pipe(
      mergeMap(({ replay }) => {
        if (replay) {
          res.status(replay.status);
          res.setHeader('Idempotent-Replayed', 'true');
          // Interceptor ini dipasang paling luar: body tersimpan sudah berupa envelope final.
          return of(replay.body);
        }
        return next.handle().pipe(
          mergeMap((result) =>
            from(
              (async () => {
                const status = res.statusCode;
                const envelope = status === 204 ? null : result;
                await db
                  .updateTable('idempotency_keys')
                  .set({ response_status: status, response_body: envelope === null ? null : JSON.stringify(envelope) })
                  .where('account_id', '=', accountId)
                  .where('key', '=', key)
                  .execute();
                return result;
              })(),
            ),
          ),
          catchError((err) =>
            from(db.deleteFrom('idempotency_keys').where('account_id', '=', accountId).where('key', '=', key).execute()).pipe(
              mergeMap(() => throwError(() => err)),
            ),
          ),
        );
      }),
    );
  }
}
