import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { AppError } from '../errors/app-error';

export class PageQuery {
  @ApiPropertyOptional({ description: 'Cursor dari meta.pagination.nextCursor permintaan sebelumnya' })
  @IsOptional()
  @IsString()
  cursor?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 50, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

/** Hasil berhalaman; interceptor respons memindahkan nextCursor ke meta.pagination. */
export class Paginated<T> {
  constructor(
    readonly items: T[],
    readonly nextCursor: string | null,
    readonly limit: number,
    /** Tambahan di meta (mis. unreadCount). */
    readonly extraMeta?: Record<string, unknown>,
  ) {}
}

export interface CursorValue {
  t: string; // ISO timestamp
  id: string;
}

export function encodeCursor(c: CursorValue): string {
  return Buffer.from(JSON.stringify(c)).toString('base64url');
}

export function decodeCursor(cursor?: string): CursorValue | null {
  if (!cursor) return null;
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as CursorValue;
    if (typeof v.t !== 'string' || typeof v.id !== 'string') throw new Error();
    return v;
  } catch {
    throw new AppError('VALIDATION_ERROR', 'Cursor tidak valid.', [{ field: 'cursor', message: 'format tidak valid' }]);
  }
}

/** Ambil limit+1 baris terurut (created desc, id desc) lalu bentuk Paginated. */
export function toPage<T>(rows: T[], limit: number, keyOf: (r: T) => CursorValue): Paginated<T> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  return new Paginated(items, hasMore ? encodeCursor(keyOf(items[items.length - 1])) : null, limit);
}
