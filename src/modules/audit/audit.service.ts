import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { sql } from 'kysely';
import { CryptoService } from '../../infrastructure/crypto/crypto.service';
import type { Db, Tx } from '../../database/database.service';
import type { AuditActorRole } from '../../database/db.types';
import type { Actor } from '../../common/request-context';

/** Objek yang merupakan orang: object_ref memakai pseudonim, bukan id (BR-27). */
const PERSON_OBJECTS = new Set(['ACCOUNT', 'DONOR_PROFILE', 'CP_MEMBERSHIP', 'ADMIN']);

export interface AuditActorRef {
  accountId: string | null;
  role: AuditActorRole;
}

export const SYSTEM_ACTOR: AuditActorRef = { accountId: null, role: 'SISTEM' };

export function auditActorOf(actor: Actor): AuditActorRef {
  let role: AuditActorRole = 'PUBLIK';
  if (actor.accountType === 'ADMIN') role = 'ADMIN';
  else if (actor.activeRole === 'CP') role = actor.membership?.role === 'PRIMARY' ? 'CP_UTAMA' : 'CP_OPERASIONAL';
  else if (actor.activeRole === 'DONATUR') role = 'DONATUR';
  return { accountId: actor.accountId, role };
}

export interface ChangeContent {
  fieldChanges?: { field: string; old: unknown; new: unknown }[];
  freeText?: Record<string, string | null | undefined>;
  subjectAccountIds?: string[];
}

export interface AuditEntry {
  actor: AuditActorRef;
  action: string;
  objectType: string;
  objectId?: string | null;
  /** Untuk objek orang: id akun pemilik (akan dipseudonimkan). */
  personAccountId?: string | null;
  oldStatus?: string | null;
  newStatus?: string | null;
  reasonCode?: string | null;
  requestId?: string | null;
  change?: ChangeContent;
}

const GENESIS = Buffer.alloc(32, 0);
const AUDIT_LOCK_KEY = 7_303_001; // pg_advisory_xact_lock: serialisasi rantai hash (TD-15)

@Injectable()
export class AuditService {
  constructor(private readonly crypto: CryptoService) {}

  async pseudonymOf(db: Db | Tx, accountId: string): Promise<string> {
    const existing = await db.selectFrom('pseudonyms').select('pseudonym').where('account_id', '=', accountId).executeTakeFirst();
    if (existing) return existing.pseudonym;
    const row = await db
      .insertInto('pseudonyms')
      .values({ account_id: accountId })
      .onConflict((oc) => oc.column('account_id').doUpdateSet({ account_id: accountId }))
      .returning('pseudonym')
      .executeTakeFirstOrThrow();
    return row.pseudonym;
  }

  /** Tulis riwayat perubahan (isi dapat diredaksi) dan kembalikan id + hash isi. */
  async writeChange(tx: Tx, objectType: string, objectId: string, change: ChangeContent): Promise<{ id: string; hash: Buffer }> {
    const content = { fieldChanges: change.fieldChanges ?? [], freeText: change.freeText ?? {} };
    const hash = this.crypto.sessionHmac(JSON.stringify(content));
    const row = await tx
      .insertInto('change_history')
      .values({
        object_type: objectType,
        object_id: objectId,
        field_changes: JSON.stringify(content.fieldChanges),
        free_text: JSON.stringify(content.freeText),
        subject_account_ids: change.subjectAccountIds ?? [],
        content_hash: hash,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return { id: row.id, hash };
  }

  static canonical(r: {
    at: Date;
    actor_pseudonym: string | null;
    actor_role: string;
    action_code: string;
    object_type: string;
    object_ref: string | null;
    old_status: string | null;
    new_status: string | null;
    reason_code: string | null;
    change_ref: string | null;
    change_hash: Buffer | null;
  }): string {
    return JSON.stringify([
      r.at.toISOString(),
      r.actor_pseudonym,
      r.actor_role,
      r.action_code,
      r.object_type,
      r.object_ref,
      r.old_status,
      r.new_status,
      r.reason_code,
      r.change_ref,
      r.change_hash ? r.change_hash.toString('hex') : null,
    ]);
  }

  static chainHash(prev: Buffer, canonical: string): Buffer {
    return createHash('sha256').update(prev).update(canonical).digest();
  }

  /** Catat event audit di transaksi yang sama dengan perubahan data (I-8). */
  async record(tx: Tx, e: AuditEntry): Promise<{ changeRef: string | null }> {
    const actorPseudonym = e.actor.accountId ? await this.pseudonymOf(tx, e.actor.accountId) : null;
    let objectRef: string | null = e.objectId ?? null;
    if (PERSON_OBJECTS.has(e.objectType) && e.personAccountId) {
      objectRef = await this.pseudonymOf(tx, e.personAccountId);
    }
    let changeRef: string | null = null;
    let changeHash: Buffer | null = null;
    if (e.change && ((e.change.fieldChanges?.length ?? 0) > 0 || Object.keys(e.change.freeText ?? {}).length > 0)) {
      const c = await this.writeChange(tx, e.objectType, e.objectId ?? objectRef ?? '00000000-0000-0000-0000-000000000000', e.change);
      changeRef = c.id;
      changeHash = c.hash;
    }
    await sql`select pg_advisory_xact_lock(${AUDIT_LOCK_KEY})`.execute(tx);
    const last = await tx.selectFrom('audit_log').select('hash').orderBy('id', 'desc').limit(1).executeTakeFirst();
    const prev = last?.hash ?? GENESIS;
    // Waktu dari DB (sama untuk seluruh transaksi) dibulatkan ke milidetik agar hash dapat direproduksi.
    const { rows } = await sql<{ now: Date }>`select date_trunc('milliseconds', clock_timestamp()) as now`.execute(tx);
    const at = rows[0].now;
    const values = {
      at,
      actor_pseudonym: actorPseudonym,
      actor_role: e.actor.role,
      action_code: e.action,
      object_type: e.objectType,
      object_ref: objectRef,
      old_status: e.oldStatus ?? null,
      new_status: e.newStatus ?? null,
      reason_code: e.reasonCode ?? null,
      change_ref: changeRef,
      change_hash: changeHash,
    };
    const hash = AuditService.chainHash(prev, AuditService.canonical(values));
    await tx
      .insertInto('audit_log')
      .values({ ...values, request_id: e.requestId ?? null, prev_hash: prev, hash })
      .execute();
    return { changeRef };
  }

  /** Verifikasi seluruh rantai hash (FR-073). */
  async verifyChain(db: Db): Promise<{ ok: boolean; checked: number; brokenAtId: string | null }> {
    let prev: Buffer = GENESIS;
    let checked = 0;
    let lastId = '0';
    for (;;) {
      const batch = await db.selectFrom('audit_log').selectAll().where('id', '>', lastId).orderBy('id').limit(1000).execute();
      if (batch.length === 0) break;
      for (const r of batch) {
        const expected = AuditService.chainHash(prev, AuditService.canonical(r));
        if (!r.prev_hash.equals(prev) || !r.hash.equals(expected)) return { ok: false, checked, brokenAtId: String(r.id) };
        prev = r.hash;
        checked++;
        lastId = String(r.id);
      }
    }
    return { ok: true, checked, brokenAtId: null };
  }
}
