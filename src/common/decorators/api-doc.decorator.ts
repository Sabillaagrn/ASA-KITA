import { applyDecorators } from '@nestjs/common';
import { ApiExtension, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { ERROR_CATALOG, ErrorCode } from '../errors/error-catalog';

export type ImplStatus = 'implemented' | 'partial' | 'mock-only' | 'not-implemented';

export interface ApiDocOptions {
  summary: string;
  description?: string;
  /** Ringkasan otorisasi dalam notasi Task 04: publik, akun, donatur, donatur✓, cp, cp:IZIN, cp-utama, admin, admin:IZIN, +BR-29 */
  access: string;
  status?: number;
  example?: unknown;
  paginated?: boolean;
  errors?: ErrorCode[];
  implStatus?: ImplStatus;
  requirements?: string[];
  idempotent?: boolean;
}

/** Dokumentasi OpenAPI seragam: envelope sukses, contoh payload, daftar error, status implementasi, akses. */
export function ApiDoc(o: ApiDocOptions): MethodDecorator {
  const status = o.status ?? 200;
  const meta = o.paginated
    ? { requestId: '0193b7c2-5f1e-7c3a-9a51-2b7f4d0c1e11', pagination: { nextCursor: null, limit: 20 } }
    : { requestId: '0193b7c2-5f1e-7c3a-9a51-2b7f4d0c1e11' };
  const description = [
    o.description ?? '',
    `**Akses:** \`${o.access}\``,
    o.requirements?.length ? `**Kebutuhan:** ${o.requirements.join(', ')}` : '',
    o.idempotent ? '**Wajib header** `Idempotency-Key`.' : '',
    `**Status implementasi:** \`${o.implStatus ?? 'implemented'}\``,
  ]
    .filter(Boolean)
    .join('\n\n');
  const decorators = [
    ApiOperation({ summary: o.summary, description }),
    ApiExtension('x-access', o.access),
    ApiExtension('x-implementation-status', o.implStatus ?? 'implemented'),
    status === 204
      ? ApiResponse({ status: 204, description: 'Berhasil tanpa isi' })
      : ApiResponse({
          status,
          description: 'Berhasil',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['success', 'data', 'meta'],
                properties: {
                  success: { type: 'boolean', enum: [true] },
                  data: o.paginated || Array.isArray(o.example) ? { type: 'array', items: { type: 'object' } } : { type: 'object', nullable: true },
                  meta: { $ref: '#/components/schemas/Meta' },
                },
              },
              example: { success: true, data: o.example ?? null, meta },
            },
          },
        }),
  ];
  const errs = new Set<ErrorCode>(o.errors ?? []);
  if (o.access !== 'publik') errs.add('UNAUTHENTICATED');
  errs.add('VALIDATION_ERROR');
  const byStatus = new Map<number, ErrorCode[]>();
  for (const code of errs) {
    const st = ERROR_CATALOG[code].status;
    byStatus.set(st, [...(byStatus.get(st) ?? []), code]);
  }
  for (const [st, codes] of byStatus) {
    decorators.push(
      ApiResponse({
        status: st,
        description: `Kode error: ${codes.join(', ')}`,
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/ErrorResponse' },
            example: {
              success: false,
              error: { code: codes[0], message: ERROR_CATALOG[codes[0]].message, details: null },
              meta: { requestId: '0193b7c2-5f1e-7c3a-9a51-2b7f4d0c1e11' },
            },
          },
        },
      }),
    );
  }
  return applyDecorators(...decorators);
}
