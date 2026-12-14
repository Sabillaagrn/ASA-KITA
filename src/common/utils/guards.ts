import { sql } from 'kysely';
import { AppError } from '../errors/app-error';
import type { Tx } from '../../database/database.service';

/** Optimistic concurrency: bandingkan version dari klien dengan baris terkunci. */
export function assertVersion(current: number, provided: number | undefined): void {
  if (provided !== undefined && provided !== null && provided !== current) {
    throw new AppError('VERSION_CONFLICT', undefined, { currentVersion: current });
  }
}

export const bump = sql<number>`version + 1`;

/** BR-29: Admin tidak boleh memproses objek yang dideklarasikan terkait dengan dirinya. */
export async function assertNoConflict(tx: Tx, adminId: string, subjects: { type: string; id: string }[]): Promise<void> {
  if (!subjects.length) return;
  const rows = await tx
    .selectFrom('admin_conflict_declarations')
    .select(['subject_type', 'subject_id'])
    .where('admin_id', '=', adminId)
    .where('revoked_at', 'is', null)
    .where((eb) => eb.or(subjects.map((s) => eb.and([eb('subject_type', '=', s.type), eb('subject_id', '=', s.id)]))))
    .execute();
  if (rows.length) throw new AppError('CONFLICT_OF_INTEREST');
}

export function isUuid(v: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}
