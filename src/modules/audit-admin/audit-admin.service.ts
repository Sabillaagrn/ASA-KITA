import { Injectable } from '@nestjs/common';
import { AppError, notFound } from '../../common/errors/app-error';
import { Paginated } from '../../common/pagination/pagination';
import type { Actor } from '../../common/request-context';
import { assertNoConflict } from '../../common/utils/guards';
import { DatabaseService, Db } from '../../database/database.service';
import { Clock } from '../../infrastructure/clock/clock';
import { CryptoService } from '../../infrastructure/crypto/crypto.service';
import { AuditService, auditActorOf } from '../audit/audit.service';

export interface AuditLogQuery {
  objectType?: string;
  objectRef?: string;
  actionCode?: string;
  from?: string;
  to?: string;
  resolveActors?: boolean;
  cursor?: string;
  limit?: number;
}

/** Audit untuk Admin (FR-073), riwayat perubahan (FR-017), identitas Donatur (FR-136, A5). */
@Injectable()
export class AuditAdminService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly crypto: CryptoService,
    private readonly clock: Clock,
  ) {}

  private get db(): Db {
    return this.database.db;
  }

  async list(actor: Actor, q: AuditLogQuery, requestId: string) {
    const limit = q.limit ?? 20;
    if (q.resolveActors && !actor.admin?.permissions.includes('LIHAT_RIWAYAT_PERUBAHAN')) throw new AppError('PERMISSION_REQUIRED', undefined, { permission: 'LIHAT_RIWAYAT_PERUBAHAN' });
    let cursorId: string | null = null;
    if (q.cursor) {
      if (!/^\d{1,19}$/.test(q.cursor)) throw new AppError('VALIDATION_ERROR', 'Cursor tidak valid.', [{ field: 'cursor', message: 'format tidak valid' }]);
      cursorId = q.cursor;
    }
    let query = this.db
      .selectFrom('audit_log')
      .select(['id', 'at', 'actor_pseudonym', 'actor_role', 'action_code', 'object_type', 'object_ref', 'old_status', 'new_status', 'reason_code', 'request_id', 'change_ref']);
    if (q.objectType) query = query.where('object_type', '=', q.objectType);
    if (q.objectRef) query = query.where('object_ref', '=', q.objectRef);
    if (q.actionCode) query = query.where('action_code', '=', q.actionCode);
    if (q.from) query = query.where('at', '>=', new Date(q.from));
    if (q.to) query = query.where('at', '<', new Date(q.to));
    if (cursorId) query = query.where('id', '<', cursorId);
    const rows = await query.orderBy('id', 'desc').limit(limit + 1).execute();
    const items = rows.slice(0, limit);
    let names = new Map<string, string>();
    if (q.resolveActors) {
      const ps = [...new Set(items.map((r) => r.actor_pseudonym).filter((x): x is string => !!x))];
      if (ps.length) {
        const res = await this.db
          .selectFrom('pseudonyms')
          .innerJoin('accounts', 'accounts.id', 'pseudonyms.account_id')
          .select(['pseudonyms.pseudonym', 'accounts.name'])
          .where('pseudonyms.pseudonym', 'in', ps)
          .where('accounts.status', '<>', 'DIHAPUS') // hanya akun yang masih ada
          .execute();
        names = new Map(res.map((r) => [r.pseudonym, r.name]));
      }
      await this.database.transaction((tx) => this.audit.record(tx, { actor: auditActorOf(actor), action: 'AUDIT_ACTORS_RESOLVED', objectType: 'AUDIT_LOG', reasonCode: `N${names.size}`, requestId }));
    }
    const next = rows.length > limit ? String(items[items.length - 1].id) : null;
    return new Paginated(
      items.map((r) => ({
        id: String(r.id),
        at: r.at,
        actor: { pseudonym: r.actor_pseudonym, role: r.actor_role, ...(q.resolveActors ? { name: (r.actor_pseudonym && names.get(r.actor_pseudonym)) ?? null } : {}) },
        actionCode: r.action_code,
        objectType: r.object_type,
        objectRef: r.object_ref,
        oldStatus: r.old_status,
        newStatus: r.new_status,
        reasonCode: r.reason_code,
        requestId: r.request_id,
        changeRef: r.change_ref,
      })),
      next,
      limit,
    );
  }

  async integrityCheck(actor: Actor, requestId: string) {
    const startedAt = this.clock.now();
    const v = await this.audit.verifyChain(this.db);
    await this.database.transaction((tx) => this.audit.record(tx, { actor: auditActorOf(actor), action: 'AUDIT_INTEGRITY_CHECKED', objectType: 'AUDIT_LOG', reasonCode: v.ok ? 'OK' : 'BROKEN', requestId }));
    return { ok: v.ok, checked: v.checked, brokenAtId: v.brokenAtId, startedAt, finishedAt: this.clock.now(), segments: [{ fromId: '1', toId: v.brokenAtId ?? 'latest', ok: v.ok }] };
  }

  async changeHistory(actor: Actor, id: string, requestId: string) {
    const row = await this.db.selectFrom('change_history').selectAll().where('id', '=', id).executeTakeFirst();
    if (!row) throw notFound('Riwayat perubahan');
    await this.database.transaction((tx) => this.audit.record(tx, { actor: auditActorOf(actor), action: 'CHANGE_HISTORY_VIEWED', objectType: 'CHANGE_HISTORY', objectId: row.id, reasonCode: 'LIHAT_RIWAYAT', requestId }));
    return {
      id: row.id,
      at: row.at,
      objectType: row.object_type,
      objectId: row.object_id,
      fieldChanges: row.redacted_at ? null : row.field_changes,
      freeText: row.redacted_at ? null : row.free_text,
      redacted: !!row.redacted_at,
      redactedAt: row.redacted_at,
    };
  }

  async donorIdentity(actor: Actor, donorId: string, purposeCode: string, purposeText: string, requestId: string) {
    return this.database.transaction(async (tx) => {
      await assertNoConflict(tx, actor.accountId, [{ type: 'DONATUR', id: donorId }]);
      const d = await tx
        .selectFrom('donor_profiles')
        .innerJoin('accounts', 'accounts.id', 'donor_profiles.account_id')
        .select(['accounts.id', 'accounts.name', 'accounts.phone_enc', 'accounts.status', 'accounts.district_id', 'donor_profiles.display_name', 'donor_profiles.is_anonymous', 'donor_profiles.verification_status'])
        .where('donor_profiles.account_id', '=', donorId)
        .executeTakeFirst();
      if (!d || d.status === 'DIHAPUS') throw notFound('Donatur');
      await this.audit.record(tx, {
        actor: auditActorOf(actor),
        action: 'DONOR_IDENTITY_ACCESSED',
        objectType: 'DONOR_PROFILE',
        objectId: donorId,
        personAccountId: donorId,
        reasonCode: purposeCode,
        requestId,
        change: { freeText: { purpose: purposeText }, subjectAccountIds: [donorId] },
      });
      return {
        accountId: d.id,
        name: d.name,
        phone: this.crypto.decrypt(d.phone_enc),
        districtId: d.district_id,
        displayName: d.display_name,
        isAnonymous: d.is_anonymous,
        verificationStatus: d.verification_status,
        accessedAt: this.clock.now(),
      };
    });
  }
}
