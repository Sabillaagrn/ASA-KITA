import { Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { AppError, notFound } from '../../common/errors/app-error';
import type { Actor } from '../../common/request-context';
import { assertNoConflict, assertVersion } from '../../common/utils/guards';
import { DatabaseService, Db, Tx } from '../../database/database.service';
import type { AppealType } from '../../database/db.types';
import { Clock } from '../../infrastructure/clock/clock';
import { AuditActorRef, AuditService, auditActorOf } from '../audit/audit.service';
import { OutboxService } from '../platform/outbox.service';
import { TransitionsService } from '../platform/transitions.service';

/** Banding atas penolakan → subjek keputusan verifikasi + efek T-xxx bila DITERIMA (SKPL §7.2.9). */
const REJECTION_APPEALS: Record<string, { subject: 'DONATUR' | 'ORGANISASI' | 'CP' | 'PENGAJUAN' | 'HIBAH'; table: 'donor_profiles' | 'organizations' | 'cp_memberships' | 'aid_requests' | 'donations'; idCol: string; statusCol: string; to: string; code: string; action: string; objectType: 'DONOR_PROFILE' | 'ORGANIZATION' | 'CP_MEMBERSHIP' | 'AID_REQUEST' | 'DONATION' }> = {
  PENOLAKAN_DONATUR: { subject: 'DONATUR', table: 'donor_profiles', idCol: 'account_id', statusCol: 'verification_status', to: 'MENUNGGU_VERIFIKASI', code: 'T-DON-06', action: 'DONOR_APPEAL_ACCEPTED', objectType: 'DONOR_PROFILE' },
  PENOLAKAN_ORGANISASI: { subject: 'ORGANISASI', table: 'organizations', idCol: 'id', statusCol: 'status', to: 'MENUNGGU_VERIFIKASI', code: 'T-ORG-06', action: 'ORG_APPEAL_ACCEPTED', objectType: 'ORGANIZATION' },
  PENOLAKAN_CP: { subject: 'CP', table: 'cp_memberships', idCol: 'id', statusCol: 'status', to: 'MENUNGGU_VERIFIKASI', code: 'T-CP-08', action: 'CP_APPEAL_ACCEPTED', objectType: 'CP_MEMBERSHIP' },
  PENOLAKAN_PENGAJUAN: { subject: 'PENGAJUAN', table: 'aid_requests', idCol: 'id', statusCol: 'status', to: 'DIAJUKAN', code: 'T-REQ-09', action: 'REQUEST_APPEAL_ACCEPTED', objectType: 'AID_REQUEST' },
  PENOLAKAN_HIBAH: { subject: 'HIBAH', table: 'donations', idCol: 'id', statusCol: 'status', to: 'DIAJUKAN', code: 'T-ITM-11', action: 'ITEM_APPEAL_ACCEPTED', objectType: 'DONATION' },
};

export interface CreateAppealInput {
  type: AppealType;
  decisionId?: string;
  shipmentId?: string;
  body: string;
}

@Injectable()
export class AppealsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly transitions: TransitionsService,
    private readonly outbox: OutboxService,
  ) {}

  private get db(): Db {
    return this.database.db;
  }

  private appellantRole(actor: Actor, type: AppealType): AuditActorRef {
    if (['PENOLAKAN_DONATUR', 'PENOLAKAN_HIBAH'].includes(type) || (type === 'KENDALA_PENYALURAN' && actor.activeRole === 'DONATUR')) return { accountId: actor.accountId, role: 'DONATUR' };
    return { accountId: actor.accountId, role: actor.membership?.role === 'OPERATIONAL' ? 'CP_OPERASIONAL' : 'CP_UTAMA' };
  }

  /** Keanggotaan CP aktor di organisasi (termasuk yang belum terverifikasi; bukan NONAKTIF). */
  private async membershipIn(db: Db | Tx, accountId: string, organizationId: string) {
    const m = await db.selectFrom('cp_memberships').select(['id', 'role', 'status']).where('account_id', '=', accountId).where('organization_id', '=', organizationId).where('status', '<>', 'NONAKTIF').executeTakeFirst();
    if (!m) return null;
    const perms = (await db.selectFrom('cp_permissions').select('permission').where('membership_id', '=', m.id).execute()).map((p) => p.permission);
    return { ...m, perms };
  }

  /** Validasi hak pengaju & tentukan subjek banding (FR-050; hak per jenis: Task 04 §2.10). */
  private async resolveSubject(tx: Tx, actor: Actor, dto: CreateAppealInput): Promise<{ subjectType: string; subjectId: string; decisionId: string | null; decidedBy: string | null }> {
    if (actor.accountType !== 'USER') throw new AppError('FORBIDDEN', 'Admin tidak dapat mengajukan banding.');
    const rej = REJECTION_APPEALS[dto.type];
    if (rej) {
      if (!dto.decisionId) throw new AppError('VALIDATION_ERROR', 'decisionId wajib untuk banding penolakan.', [{ field: 'decisionId', message: 'wajib' }]);
      const d = await tx.selectFrom('verification_decisions').select(['id', 'subject_type', 'subject_id', 'decision', 'decided_by', 'appeal_window_ends_at']).where('id', '=', dto.decisionId).executeTakeFirst();
      if (!d || d.subject_type !== rej.subject) throw notFound('Keputusan');
      // Kepemilikan: keputusan atas diri/hibah/organisasi/pengajuan pengaju. Selain itu 404 (anti-enumerasi).
      let owner = false;
      if (rej.subject === 'DONATUR') owner = d.subject_id === actor.accountId;
      else if (rej.subject === 'HIBAH') owner = !!(await tx.selectFrom('donations').select('id').where('id', '=', d.subject_id).where('donor_account_id', '=', actor.accountId).executeTakeFirst());
      else if (rej.subject === 'ORGANISASI') owner = (await this.membershipIn(tx, actor.accountId, d.subject_id))?.role === 'PRIMARY';
      else if (rej.subject === 'CP') {
        const target = await tx.selectFrom('cp_memberships').select(['account_id', 'organization_id']).where('id', '=', d.subject_id).executeTakeFirstOrThrow();
        owner = target.account_id === actor.accountId || (await this.membershipIn(tx, actor.accountId, target.organization_id))?.role === 'PRIMARY';
      } else {
        const r = await tx.selectFrom('aid_requests').select('organization_id').where('id', '=', d.subject_id).executeTakeFirstOrThrow();
        const m = await this.membershipIn(tx, actor.accountId, r.organization_id);
        owner = !!m && m.status === 'TERVERIFIKASI' && (m.role === 'PRIMARY' || m.perms.includes('KELOLA_PENGAJUAN'));
      }
      if (!owner) throw notFound('Keputusan');
      if (d.decision !== 'DITOLAK') throw new AppError('BUSINESS_RULE_VIOLATION', 'Banding hanya untuk keputusan penolakan.');
      if (!d.appeal_window_ends_at || d.appeal_window_ends_at.getTime() < this.clock.now().getTime()) throw new AppError('DEADLINE_PASSED', 'Batas 30 hari pengajuan banding sudah lewat.', { appealWindowEndsAt: d.appeal_window_ends_at });
      return { subjectType: rej.subject, subjectId: d.subject_id, decisionId: d.id, decidedBy: d.decided_by };
    }
    if (dto.type === 'KEBUTUHAN_MENDESAK') {
      const m = actor.membership;
      if (actor.activeRole !== 'CP' || !m || m.status !== 'TERVERIFIKASI' || !(m.role === 'PRIMARY' || m.permissions.includes('KELOLA_PENGAJUAN'))) throw new AppError('PERMISSION_REQUIRED', undefined, { permission: 'KELOLA_PENGAJUAN' });
      if (m.organizationStatus !== 'TERVERIFIKASI') throw new AppError('FORBIDDEN', 'Organisasi belum terverifikasi.');
      const open = await tx.selectFrom('appeals').select('id').where('type', '=', 'KEBUTUHAN_MENDESAK').where('subject_id', '=', m.organizationId).where((eb) => eb.or([eb('status', 'in', ['DIAJUKAN', 'DITINJAU']), eb.and([eb('status', '=', 'DITERIMA'), eb('quota_exception_used', '=', false)])])).executeTakeFirst();
      if (open) throw new AppError('DUPLICATE', 'Masih ada banding kebutuhan mendesak yang berjalan atau pengecualian kuota yang belum dipakai.');
      return { subjectType: 'ORGANISASI', subjectId: m.organizationId, decisionId: null, decidedBy: null };
    }
    // KENDALA_PENYALURAN: CP penerima (KELOLA_PENERIMAAN) atau Donatur pemilik hibah.
    if (!dto.shipmentId) throw new AppError('VALIDATION_ERROR', 'shipmentId wajib untuk banding kendala penyaluran.', [{ field: 'shipmentId', message: 'wajib' }]);
    const s = await tx
      .selectFrom('shipments')
      .innerJoin('matches', 'matches.id', 'shipments.match_id')
      .innerJoin('donations', 'donations.id', 'matches.donation_id')
      .innerJoin('aid_requests', 'aid_requests.id', 'matches.aid_request_id')
      .select(['shipments.id', 'donations.donor_account_id', 'aid_requests.organization_id'])
      .where('shipments.id', '=', dto.shipmentId)
      .executeTakeFirst();
    if (!s) throw notFound('Pengiriman');
    const m = actor.membership;
    const isCp = actor.activeRole === 'CP' && m?.organizationId === s.organization_id && m.status === 'TERVERIFIKASI' && (m.role === 'PRIMARY' || m.permissions.includes('KELOLA_PENERIMAAN'));
    const isDonor = actor.activeRole === 'DONATUR' && s.donor_account_id === actor.accountId;
    if (!isCp && !isDonor) throw notFound('Pengiriman');
    return { subjectType: 'PENGIRIMAN', subjectId: s.id, decisionId: null, decidedBy: null };
  }

  async create(actor: Actor, dto: CreateAppealInput, requestId: string) {
    return this.database.transaction(async (tx) => {
      const subj = await this.resolveSubject(tx, actor, dto);
      if (subj.decisionId) {
        const exists = await tx.selectFrom('appeals').select('id').where('decision_id', '=', subj.decisionId).executeTakeFirst();
        if (exists) throw new AppError('APPEAL_EXISTS');
      }
      // FR-074: bila tidak ada Admin aktif selain pemutus awal, banding "menunggu peninjau" dan SLA dijeda.
      const eligible = await tx.selectFrom('admin_profiles').select(sql<number>`count(*)::int`.as('n')).where('status', '=', 'AKTIF').$if(!!subj.decidedBy, (q) => q.where('account_id', '<>', subj.decidedBy!)).executeTakeFirstOrThrow();
      const body = await this.audit.writeChange(tx, 'APPEAL', subj.subjectId, { freeText: { body: dto.body }, subjectAccountIds: [actor.accountId] });
      let row;
      try {
        row = await tx
          .insertInto('appeals')
          .values({ type: dto.type, decision_id: subj.decisionId, subject_type: subj.subjectType, subject_id: subj.subjectId, appellant_account_id: actor.accountId, body_ref: body.id, sla_paused: eligible.n === 0 })
          .returning(['id', 'status', 'sla_paused', 'created_at', 'version'])
          .executeTakeFirstOrThrow();
      } catch (e) {
        if ((e as { constraint?: string }).constraint === 'appeals_one_per_decision_uq') throw new AppError('APPEAL_EXISTS');
        throw e;
      }
      await this.transitions.record(tx, { objectType: 'APPEAL', objectId: row.id, from: null, to: 'DIAJUKAN', code: 'T-APL-01', action: 'APPEAL_SUBMITTED', actor: this.appellantRole(actor, dto.type), reasonCode: dto.type, requestId });
      return { id: row.id, type: dto.type, status: row.status, subjectType: subj.subjectType, subjectId: subj.subjectId, decisionId: subj.decisionId, awaitingReviewer: row.sla_paused, createdAt: row.created_at, version: row.version };
    });
  }

  async mine(actor: Actor) {
    const rows = await this.db.selectFrom('appeals').select(['id', 'type', 'status', 'subject_type', 'subject_id', 'decision_id', 'sla_paused', 'decided_at', 'quota_exception_used', 'created_at', 'version']).where('appellant_account_id', '=', actor.accountId).orderBy('created_at', 'desc').limit(100).execute();
    return rows.map((r) => this.view(r));
  }

  async queue(status?: 'DIAJUKAN' | 'DITINJAU' | 'DITERIMA' | 'DITOLAK') {
    let q = this.db.selectFrom('appeals').select(['id', 'type', 'status', 'subject_type', 'subject_id', 'decision_id', 'sla_paused', 'decided_at', 'quota_exception_used', 'created_at', 'version', 'reviewer_admin_id']);
    q = status ? q.where('status', '=', status) : q.where('status', 'in', ['DIAJUKAN', 'DITINJAU']);
    const rows = await q.orderBy('created_at').limit(200).execute();
    return rows.map((r) => ({ ...this.view(r), reviewerAdminId: r.reviewer_admin_id }));
  }

  private view(r: { id: string; type: AppealType; status: string; subject_type: string; subject_id: string; decision_id: string | null; sla_paused: boolean; decided_at: Date | null; quota_exception_used: boolean; created_at: Date; version: number }) {
    return { id: r.id, type: r.type, status: r.status, subjectType: r.subject_type, subjectId: r.subject_id, decisionId: r.decision_id, awaitingReviewer: r.sla_paused, decidedAt: r.decided_at, quotaExceptionUsed: r.type === 'KEBUTUHAN_MENDESAK' ? r.quota_exception_used : undefined, createdAt: r.created_at, version: r.version };
  }

  private async conflictSubjects(tx: Tx, subjectType: string, subjectId: string): Promise<{ type: string; id: string }[]> {
    if (subjectType === 'CP') {
      const m = await tx.selectFrom('cp_memberships').select('organization_id').where('id', '=', subjectId).executeTakeFirst();
      return m ? [{ type: 'ORGANISASI', id: m.organization_id }] : [];
    }
    if (subjectType === 'PENGAJUAN') {
      const r = await tx.selectFrom('aid_requests').select('organization_id').where('id', '=', subjectId).executeTakeFirst();
      return [{ type: 'PENGAJUAN', id: subjectId }, ...(r ? [{ type: 'ORGANISASI', id: r.organization_id }] : [])];
    }
    if (subjectType === 'HIBAH') {
      const d = await tx.selectFrom('donations').select('donor_account_id').where('id', '=', subjectId).executeTakeFirst();
      return [{ type: 'HIBAH', id: subjectId }, ...(d ? [{ type: 'DONATUR', id: d.donor_account_id }] : [])];
    }
    return [{ type: subjectType, id: subjectId }];
  }

  async claim(actor: Actor, id: string, requestId: string) {
    return this.database.transaction(async (tx) => {
      const a = await tx.selectFrom('appeals').leftJoin('verification_decisions', 'verification_decisions.id', 'appeals.decision_id').select(['appeals.id', 'appeals.status', 'appeals.subject_type', 'appeals.subject_id', 'appeals.version', 'verification_decisions.decided_by']).where('appeals.id', '=', id).forUpdate('appeals').executeTakeFirst();
      if (!a) throw notFound('Banding');
      // BR-16 / BR-29: bukan pemutus awal dan tidak terkait objek.
      if (a.decided_by === actor.accountId) throw new AppError('CONFLICT_OF_INTEREST', 'Anda pemutus keputusan awal sehingga tidak dapat meninjau banding ini.');
      await assertNoConflict(tx, actor.accountId, await this.conflictSubjects(tx, a.subject_type, a.subject_id));
      if (a.status !== 'DIAJUKAN') throw new AppError(a.status === 'DITINJAU' ? 'ALREADY_DECIDED' : 'TRANSITION_NOT_ALLOWED', a.status === 'DITINJAU' ? 'Banding sudah diambil peninjau lain.' : undefined, { currentStatus: a.status, transition: 'T-APL-02' });
      const row = await tx.updateTable('appeals').set({ status: 'DITINJAU', reviewer_admin_id: actor.accountId, sla_paused: false, version: sql`version + 1` }).where('id', '=', id).returning(['id', 'status', 'version']).executeTakeFirstOrThrow();
      await this.transitions.record(tx, { objectType: 'APPEAL', objectId: id, from: 'DIAJUKAN', to: 'DITINJAU', code: 'T-APL-02', action: 'APPEAL_CLAIMED', actor: auditActorOf(actor), requestId });
      return { id: row.id, status: row.status, reviewerAdminId: actor.accountId, version: row.version };
    });
  }

  async decide(actor: Actor, id: string, decision: 'DITERIMA' | 'DITOLAK', reason: string, version: number | undefined, requestId: string) {
    return this.database.transaction(async (tx) => {
      const a = await tx.selectFrom('appeals').selectAll().where('id', '=', id).forUpdate().executeTakeFirst();
      if (!a) throw notFound('Banding');
      assertVersion(a.version, version);
      if (a.status === 'DITERIMA' || a.status === 'DITOLAK') throw new AppError('ALREADY_DECIDED');
      if (a.status !== 'DITINJAU') throw new AppError('TRANSITION_NOT_ALLOWED', 'Ambil banding untuk ditinjau terlebih dahulu.', { currentStatus: a.status, transition: 'T-APL-03' });
      if (a.reviewer_admin_id !== actor.accountId) throw new AppError('FORBIDDEN', 'Hanya Admin peninjau yang dapat memutus banding ini.');
      const who = auditActorOf(actor);
      const now = this.clock.now();
      let effect: { transition: string; subjectStatus: string } | { quotaException: true } | null = null;
      if (decision === 'DITERIMA') {
        const rej = REJECTION_APPEALS[a.type];
        if (rej) {
          // Efek dijalankan dalam transaksi yang sama; subjek harus masih DITOLAK.
          const subj = await tx.selectFrom(rej.table).select([`${rej.statusCol} as status` as any]).where(rej.idCol as any, '=', a.subject_id).forUpdate().executeTakeFirst() as { status: string } | undefined;
          if (!subj) throw notFound('Subjek banding');
          if (subj.status !== 'DITOLAK') throw new AppError('TRANSITION_NOT_ALLOWED', 'Status subjek sudah berubah sehingga banding tidak dapat diterapkan.', { currentStatus: subj.status, transition: rej.code });
          await tx.updateTable(rej.table).set({ [rej.statusCol]: rej.to, version: sql`version + 1` } as any).where(rej.idCol as any, '=', a.subject_id).execute();
          const personAccountId = rej.subject === 'DONATUR' ? a.subject_id : rej.subject === 'CP' ? (await tx.selectFrom('cp_memberships').select('account_id').where('id', '=', a.subject_id).executeTakeFirst())?.account_id ?? null : null;
          await this.transitions.record(tx, { objectType: rej.objectType, objectId: a.subject_id, personAccountId, from: 'DITOLAK', to: rej.to, code: rej.code, action: rej.action, actor: { accountId: null, role: 'SISTEM' }, reasonCode: 'BANDING_DITERIMA', requestId });
          effect = { transition: rej.code, subjectStatus: rej.to };
        } else if (a.type === 'KEBUTUHAN_MENDESAK') {
          effect = { quotaException: true }; // FR-014: satu pengajuan tambahan walau kuota penuh (dipakai otomatis saat POST /aid-requests)
        }
      }
      await tx.updateTable('appeals').set({ status: decision, decided_at: now, version: sql`version + 1` }).where('id', '=', id).execute();
      await this.transitions.record(tx, { objectType: 'APPEAL', objectId: id, from: 'DITINJAU', to: decision, code: 'T-APL-03', action: decision === 'DITERIMA' ? 'APPEAL_ACCEPTED' : 'APPEAL_REJECTED', actor: who, reasonCode: a.type, requestId, change: { freeText: { reason }, subjectAccountIds: [a.appellant_account_id] } });
      await this.outbox.emit(tx, 'APPEAL_DECIDED', 'APPEAL', id, [{ accountId: a.appellant_account_id, title: 'Hasil banding', body: decision === 'DITERIMA' ? 'Banding Anda diterima.' : 'Banding Anda ditolak. Lihat alasan pada detail banding.', linkType: 'APPEAL', linkId: id, whatsapp: true }]);
      return { id, status: decision, decidedAt: now, effect };
    });
  }
}
