import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { Response } from 'express';
import { AppError } from '../errors/app-error';
import { ERROR_CATALOG, ErrorCode } from '../errors/error-catalog';
import type { AppRequest } from '../request-context';

/** Pemetaan constraint DB → kode error (constraint adalah jaring pengaman terakhir). */
const CONSTRAINT_MAP: Record<string, ErrorCode> = {
  matches_one_active_per_donation_uq: 'ACTIVE_MATCH_EXISTS',
  matches_one_active_per_request_uq: 'ACTIVE_MATCH_EXISTS',
  shipping_quotes_one_pending_uq: 'ALREADY_DECIDED',
  shipping_quotes_one_approved_uq: 'ALREADY_DECIDED',
  accounts_phone_hmac_live_uq: 'DUPLICATE',
  cp_memberships_one_active_per_account_uq: 'ALREADY_CP',
  cp_memberships_one_primary_uq: 'BUSINESS_RULE_VIOLATION',
  appeals_one_per_decision_uq: 'APPEAL_EXISTS',
  shipments_match_id_key: 'DUPLICATE',
};

interface ErrBody {
  code: ErrorCode;
  message: string;
  details: unknown;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exception');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<AppRequest>();
    const res = ctx.getResponse<Response>();
    const { status, body, headers } = this.map(exception);
    if (status >= 500) {
      this.logger.error(`${req.method} ${req.route?.path ?? req.path} ${(exception as Error)?.message}`, (exception as Error)?.stack);
    }
    for (const [k, v] of Object.entries(headers ?? {})) res.setHeader(k, v);
    res.status(status).json({ success: false, error: body, meta: { requestId: req.requestId } });
  }

  private map(e: unknown): { status: number; body: ErrBody; headers?: Record<string, string> } {
    if (e instanceof AppError) {
      return { status: e.status, body: { code: e.code, message: e.message, details: e.details ?? null }, headers: e.headers };
    }
    const bp = e as { type?: string };
    if (bp?.type === 'entity.too.large') {
      return { status: 413, body: { code: 'PAYLOAD_TOO_LARGE', message: ERROR_CATALOG.PAYLOAD_TOO_LARGE.message, details: null } };
    }
    if (bp?.type === 'entity.parse.failed') {
      return { status: 400, body: { code: 'VALIDATION_ERROR', message: 'Body JSON tidak valid.', details: null } };
    }
    if (e instanceof ThrottlerException) {
      return { status: 429, body: { code: 'RATE_LIMITED', message: ERROR_CATALOG.RATE_LIMITED.message, details: null }, headers: { 'Retry-After': '60' } };
    }
    if (e instanceof HttpException) {
      const status = e.getStatus();
      const resp = e.getResponse() as any;
      if (status === 400 && Array.isArray(resp?.message)) {
        return {
          status: 400,
          body: { code: 'VALIDATION_ERROR', message: ERROR_CATALOG.VALIDATION_ERROR.message, details: resp.message.map((m: string) => toDetail(m)) },
        };
      }
      const code: ErrorCode =
        status === 404 ? 'NOT_FOUND' : status === 401 ? 'UNAUTHENTICATED' : status === 403 ? 'FORBIDDEN' : status === 413 ? 'PAYLOAD_TOO_LARGE' : status === 415 ? 'UNSUPPORTED_MEDIA_TYPE' : status >= 500 ? 'INTERNAL_ERROR' : 'VALIDATION_ERROR';
      return { status, body: { code, message: ERROR_CATALOG[code].message, details: null } };
    }
    const pg = e as { code?: string; constraint?: string; message?: string };
    if (pg && typeof pg.code === 'string') {
      if (pg.code === '23505') {
        const code = CONSTRAINT_MAP[pg.constraint ?? ''] ?? 'DUPLICATE';
        return { status: ERROR_CATALOG[code].status, body: { code, message: ERROR_CATALOG[code].message, details: { constraint: pg.constraint } } };
      }
      if (pg.code === '23514' || pg.code === 'P0001' || pg.code === '23503') {
        return {
          status: 422,
          body: { code: 'BUSINESS_RULE_VIOLATION', message: ERROR_CATALOG.BUSINESS_RULE_VIOLATION.message, details: { constraint: pg.constraint ?? null, rule: pg.code === 'P0001' ? pg.message : null } },
        };
      }
      if (pg.code === '40001' || pg.code === '40P01') {
        return { status: 409, body: { code: 'VERSION_CONFLICT', message: 'Terjadi konflik proses bersamaan. Silakan coba lagi.', details: null } };
      }
      if (pg.code === '22P02') {
        return { status: 404, body: { code: 'NOT_FOUND', message: ERROR_CATALOG.NOT_FOUND.message, details: null } };
      }
    }
    return { status: 500, body: { code: 'INTERNAL_ERROR', message: ERROR_CATALOG.INTERNAL_ERROR.message, details: null } };
  }
}

function toDetail(m: string): { field: string; message: string } {
  const field = m.split(' ')[0];
  return { field, message: m };
}
