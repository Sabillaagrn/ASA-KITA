import { Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { AppError, notFound } from '../../common/errors/app-error';
import type { Actor } from '../../common/request-context';
import { assertNoConflict, assertVersion } from '../../common/utils/guards';
import { DatabaseService, Db, Tx } from '../../database/database.service';
import type { ChecklistResult, FlagKind, FlagSubject, VerificationDecision, VerificationSubject } from '../../database/db.types';
import { Clock, DAY, HOUR, addMs } from '../../infrastructure/clock/clock';
import { CryptoService } from '../../infrastructure/crypto/crypto.service';
import { AuditService, auditActorOf } from '../audit/audit.service';
import { MatchCancellationService } from '../domain/match-cancellation.service';
import { ScoringService } from '../matching/scoring.service';
import { BusinessConfigService } from '../platform/business-config.service';
import { OutboxService } from '../platform/outbox.service';
import { TransitionsService } from '../platform/transitions.service';

export const QUEUE_TYPES = ['DONATUR', 'ORGANISASI', 'CP', 'PENGAJUAN', 'HIBAH'] as const;
export type QueueType = (typeof QUEUE_TYPES)[number];

interface SubjectRow {
  id: string;
  status: string;
  version: number;
  ownerAccountId: string | null;
  conflictSubjects: { type: string; id: string }[];
  isFood?: boolean;
}

/** Peta transisi verifikasi per subjek (SKPL §7.2). */
const TRANSITIONS: Record<QueueType, { pending: string[]; codes: Record<VerificationDecision, string>; actions: Record<VerificationDecision, string> }> = {
  DONATUR: { pending: ['MENUNGGU_VERIFIKASI'], codes: { TERVERIFIKASI: 'T-DON-02', PERLU_REVISI: 'T-DON-03', DITOLAK: 'T-DON-05' }, actions: { TERVERIFIKASI: 'DONOR_VERIFIED', PERLU_REVISI: 'DONOR_REVISION_REQUESTED', DITOLAK: 'DONOR_REJECTED' } },
  ORGANISASI: { pending: ['MENUNGGU_VERIFIKASI'], codes: { TERVERIFIKASI: 'T-ORG-03', PERLU_REVISI: 'T-ORG-04', DITOLAK: 'T-ORG-05' }, actions: { TERVERIFIKASI: 'ORG_VERIFIED', PERLU_REVISI: 'ORG_REVISION_REQUESTED', DITOLAK: 'ORG_REJECTED' } },
  CP: { pending: ['MENUNGGU_VERIFIKASI'], codes: { TERVERIFIKASI: 'T-CP-04', PERLU_REVISI: 'T-CP-05', DITOLAK: 'T-CP-06' }, actions: { TERVERIFIKASI: 'CP_VERIFIED', PERLU_REVISI: 'CP_REVISION_REQUESTED', DITOLAK: 'CP_REJECTED' } },
  PENGAJUAN: { pending: ['DIAJUKAN'], codes: { TERVERIFIKASI: 'T-REQ-02', PERLU_REVISI: 'T-REQ-03', DITOLAK: 'T-REQ-04' }, actions: { TERVERIFIKASI: 'REQUEST_VERIFIED', PERLU_REVISI: 'REQUEST_REVISION_REQUESTED', DITOLAK: 'REQUEST_REJECTED' } },
  HIBAH: { pending: ['DIAJUKAN'], codes: { TERVERIFIKASI: 'T-ITM-02', PERLU_REVISI: 'T-ITM-03', DITOLAK: 'T-ITM-04' }, actions: { TERVERIFIKASI: 'ITEM_VERIFIED', PERLU_REVISI: 'ITEM_REVISION_REQUESTED', DITOLAK: 'ITEM_REJECTED' } },
};
const OBJECT_TYPE: Record<QueueType, 'DONOR_PROFILE' | 'ORGANIZATION' | 'CP_MEMBERSHIP' | 'AID_REQUEST' | 'DONATION'> = {
  DONATUR: 'DONOR_PROFILE', ORGANISASI: 'ORGANIZATION', CP: 'CP_MEMBERSHIP', PENGAJUAN: 'AID_REQUEST', HIBAH: 'DONATION',
};

@Injectable()
export class VerificationService {
  constructor(
    private readonly database: DatabaseService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly transitions: TransitionsService,
    private readonly outbox: OutboxService,
    private readonly config: BusinessConfigService,
    private readonly scoring: ScoringService,
    private readonly matchCancel: MatchCancellationService,
  ) {}

  get db(): Db {
    return this.database.db;
  }

  // ------------------------------------------------------------------ Antrean (FR-025)
  async queue(type: QueueType) {
    const cfg = await this.config.active(this.db);
    const slaMs = cfg.params.timeouts.TO07_verificationSlaHours * HOUR;
    const now = this.clock.now();
    let rows: { id: string; label: string; status: string; waitingSince: Date; extra?: Record<string, unknown> }[] = [];
    if (type === 'DONATUR') {
      const r = await this.db.selectFrom('donor_profiles').innerJoin('accounts', 'accounts.id', 'donor_profiles.account_id').select(['donor_profiles.account_id as id', 'accounts.name', 'donor_profiles.verification_status as status', 'donor_profiles.updated_at']).where('donor_profiles.verification_status', '=', 'MENUNGGU_VERIFIKASI').orderBy('donor_profiles.updated_at').limit(100).execute();
      rows = r.map((x) => ({ id: x.id, label: x.name, status: x.status, waitingSince: x.updated_at }));
    } else if (type === 'ORGANISASI') {
      const r = await this.db.selectFrom('organizations').select(['id', 'name', 'status', 'updated_at', 'district_id', 'category_code']).where('status', '=', 'MENUNGGU_VERIFIKASI').orderBy('updated_at').limit(100).execute();
      rows = r.map((x) => ({ id: x.id, label: x.name, status: x.status, waitingSince: x.updated_at, extra: { districtId: x.district_id, categoryCode: x.category_code } }));
    } else if (type === 'CP') {
      const r = await this.db.selectFrom('cp_memberships').innerJoin('accounts', 'accounts.id', 'cp_memberships.account_id').innerJoin('organizations', 'organizations.id', 'cp_memberships.organization_id').select(['cp_memberships.id', 'accounts.name', 'cp_memberships.status', 'cp_memberships.updated_at', 'cp_memberships.role', 'organizations.name as org_name']).where('cp_memberships.status', '=', 'MENUNGGU_VERIFIKASI').orderBy('cp_memberships.updated_at').limit(100).execute();
      rows = r.map((x) => ({ id: x.id, label: `${x.name} (${x.org_name})`, status: x.status, waitingSince: x.updated_at, extra: { role: x.role } }));
    } else if (type === 'PENGAJUAN') {
      const r = await this.db.selectFrom('aid_requests').innerJoin('organizations', 'organizations.id', 'aid_requests.organization_id').innerJoin('catalog_items', 'catalog_items.id', 'aid_requests.catalog_item_id').select(['aid_requests.id', 'organizations.name as org_name', 'catalog_items.name as item', 'aid_requests.status', 'aid_requests.updated_at', 'aid_requests.urgency']).where('aid_requests.status', '=', 'DIAJUKAN').orderBy('aid_requests.updated_at').limit(100).execute();
      rows = r.map((x) => ({ id: x.id, label: `${x.item} — ${x.org_name}`, status: x.status, waitingSince: x.updated_at, extra: { urgency: x.urgency } }));
    } else {
      const r = await this.db.selectFrom('donations').innerJoin('catalog_items', 'catalog_items.id', 'donations.catalog_item_id').select(['donations.id', 'catalog_items.name as item', 'donations.status', 'donations.updated_at', 'donations.kind', 'donations.best_before']).where('donations.status', '=', 'DIAJUKAN').orderBy('donations.updated_at').limit(100).execute();
      rows = r.map((x) => ({ id: x.id, label: x.item, status: x.status, waitingSince: x.updated_at, extra: { kind: x.kind, bestBefore: x.best_before } }));
    }
    return rows.map((x) => ({ ...x, slaBreached: now.getTime() - x.waitingSince.getTime() > slaMs }));
  }

  // ------------------------------------------------------------------ Subjek
  private async loadSubject(db: Db | Tx, type: QueueType, id: string, lock = false): Promise<SubjectRow> {
    const fu = <T extends { forUpdate: () => T }>(q: T): T => (lock ? q.forUpdate() : q);
    if (type === 'DONATUR') {
      const r = await fu(db.selectFrom('donor_profiles').select(['account_id', 'verification_status', 'version']).where('account_id', '=', id)).executeTakeFirst();
      if (!r) throw notFound('Donatur');
      return { id, status: r.verification_status, version: r.version, ownerAccountId: id, conflictSubjects: [{ type: 'DONATUR', id }] };
    }
    if (type === 'ORGANISASI') {
      const r = await fu(db.selectFrom('organizations').select(['id', 'status', 'version']).where('id', '=', id)).executeTakeFirst();
      if (!r) throw notFound('Organisasi');
      return { id, status: r.status, version: r.version, ownerAccountId: null, conflictSubjects: [{ type: 'ORGANISASI', id }] };
    }
    if (type === 'CP') {
      const r = await fu(db.selectFrom('cp_memberships').select(['id', 'status', 'version', 'account_id', 'organization_id']).where('id', '=', id)).executeTakeFirst();
      if (!r) throw notFound('CP');
      return { id, status: r.status, version: r.version, ownerAccountId: r.account_id, conflictSubjects: [{ type: 'ORGANISASI', id: r.organization_id }] };
    }
    if (type === 'PENGAJUAN') {
      const r = await fu(db.selectFrom('aid_requests').select(['id', 'status', 'version', 'organization_id']).where('id', '=', id)).executeTakeFirst();
      if (!r) throw notFound('Pengajuan');
      return { id, status: r.status, version: r.version, ownerAccountId: null, conflictSubjects: [{ type: 'PENGAJUAN', id }, { type: 'ORGANISASI', id: r.organization_id }] };
    }
    const r = await fu(db.selectFrom('donations').select(['id', 'status', 'version', 'donor_account_id', 'kind']).where('id', '=', id)).executeTakeFirst();
    if (!r) throw notFound('Hibah');
    return { id, status: r.status, version: r.version, ownerAccountId: r.donor_account_id, conflictSubjects: [{ type: 'HIBAH', id }, { type: 'DONATUR', id: r.donor_account_id }], isFood: r.kind === 'MAKANAN' };
  }

  private async latestChecklist(db: Db | Tx, type: VerificationSubject, id: string) {
    const defs = await db.selectFrom('checklist_definitions').selectAll().where('subject_type', '=', type).where('active', '=', true).orderBy('sort_order').execute();
    const results = await db
      .selectFrom('checklist_results')
      .select(['item_code', 'result', 'checked_at', 'checked_by'])
      .where('subject_type', '=', type)
      .where('subject_id', '=', id)
      .orderBy('checked_at', 'desc')
      .execute();
    return defs.map((d) => {
      const latest = results.find((r) => r.item_code === d.item_code);
      return { itemCode: d.item_code, label: d.label, rule: d.mandatory_rule, result: latest?.result ?? null, checkedAt: latest?.checked_at ?? null };
    });
  }

  async subjectView(actor: Actor, type: QueueType, id: string, requestId: string) {
    const s = await this.loadSubject(this.db, type, id);
    await this.database.transaction((tx) => assertNoConflict(tx, actor.accountId, s.conflictSubjects));
    const checklist = await this.latestChecklist(this.db, type, id);
    const decisions = await this.db.selectFrom('verification_decisions').select(['id', 'decision', 'reason_code', 'decided_at']).where('subject_type', '=', type).where('subject_id', '=', id).orderBy('decided_at', 'desc').execute();
    const history = await this.db.selectFrom('status_transitions').select(['from_status', 'to_status', 'transition_code', 'at', 'reason_code']).where('object_id', '=', id).orderBy('at').execute();
    let data: Record<string, unknown> = {};
    let files: unknown[] = [];
    if (type === 'DONATUR') {
      const a = await this.db.selectFrom('accounts').innerJoin('donor_profiles', 'donor_profiles.account_id', 'accounts.id').leftJoin('districts', 'districts.id', 'accounts.district_id').select(['accounts.name', 'accounts.phone_enc', 'districts.name as district', 'donor_profiles.display_name', 'donor_profiles.is_anonymous', 'donor_profiles.ktp_required', 'donor_profiles.ktp_indicator', 'accounts.created_at']).where('accounts.id', '=', id).executeTakeFirstOrThrow();
      const rejectedDonations = await this.db.selectFrom('donations').select(sql<number>`count(*)::int`.as('n')).where('donor_account_id', '=', id).where('status', '=', 'DITOLAK').executeTakeFirstOrThrow();
      const openAbuse = await this.db.selectFrom('reports').select(sql<number>`count(*)::int`.as('n')).where('subject_type', '=', 'DONATUR').where('subject_id', '=', id).where('type', '=', 'PENYALAHGUNAAN').where('status', '=', 'TERBUKA').executeTakeFirstOrThrow();
      data = { name: a.name, whatsapp: this.crypto.decrypt(a.phone_enc), district: a.district, displayName: a.display_name, isAnonymous: a.is_anonymous, ktpRequired: a.ktp_required, ktpIndicator: a.ktp_indicator, registeredAt: a.created_at, ktpIndicators: { b_openAbuseReports: openAbuse.n, c_rejectedDonations: rejectedDonations.n } };
      files = await this.db.selectFrom('files').select(['id', 'kind', 'sensitivity', 'content_type', 'created_at']).where('subject_type', '=', 'DONATUR').where('subject_id', '=', id).where('status', '=', 'AKTIF').where('kind', '=', 'KTP').execute();
      await this.database.transaction((tx) => this.audit.record(tx, { actor: auditActorOf(actor), action: 'DONOR_IDENTITY_ACCESSED', objectType: 'DONOR_PROFILE', personAccountId: id, reasonCode: 'VERIFIKASI', requestId }));
    } else if (type === 'ORGANISASI') {
      const o = await this.db.selectFrom('organizations').innerJoin('districts', 'districts.id', 'organizations.district_id').selectAll('organizations').select('districts.name as district_name').where('organizations.id', '=', id).executeTakeFirstOrThrow();
      const primary = await this.db.selectFrom('cp_memberships').leftJoin('accounts', 'accounts.id', 'cp_memberships.account_id').select(['cp_memberships.id', 'cp_memberships.status', 'accounts.name']).where('organization_id', '=', id).where('role', '=', 'PRIMARY').where('cp_memberships.status', '<>', 'NONAKTIF').executeTakeFirst();
      const dups = await this.db.selectFrom('org_duplicate_candidates').innerJoin('organizations as x', 'x.id', 'org_duplicate_candidates.other_organization_id').select(['org_duplicate_candidates.id', 'x.id as other_id', 'x.name', 'x.status', 'org_duplicate_candidates.reason', 'org_duplicate_candidates.similarity', 'org_duplicate_candidates.reviewed_at']).where('organization_id', '=', id).execute();
      data = { name: o.name, categoryCode: o.category_code, categoryOther: o.category_other, addressLine: o.address_line, district: o.district_name, lat: o.lat, lng: o.lng, description: o.description, primaryCp: primary ? { membershipId: primary.id, name: primary.name, status: primary.status } : null, duplicateCandidates: dups };
      files = await this.db.selectFrom('files').select(['id', 'kind', 'sensitivity', 'content_type', 'created_at']).where('subject_type', '=', 'ORGANISASI').where('subject_id', '=', id).where('status', '=', 'AKTIF').execute();
    } else if (type === 'CP') {
      const m = await this.db.selectFrom('cp_memberships').leftJoin('accounts', 'accounts.id', 'cp_memberships.account_id').innerJoin('organizations', 'organizations.id', 'cp_memberships.organization_id').select(['cp_memberships.role', 'cp_memberships.position_title', 'accounts.name', 'accounts.phone_enc', 'organizations.id as org_id', 'organizations.name as org_name', 'cp_memberships.account_id']).where('cp_memberships.id', '=', id).executeTakeFirstOrThrow();
      const otherActive = m.account_id ? await this.db.selectFrom('cp_memberships').select('id').where('account_id', '=', m.account_id).where('id', '<>', id).where('status', 'not in', ['NONAKTIF', 'DITOLAK']).execute() : [];
      data = { name: m.name, whatsapp: this.crypto.decrypt(m.phone_enc), role: m.role, positionTitle: m.position_title, organization: { id: m.org_id, name: m.org_name }, otherActiveMemberships: otherActive.length };
      files = await this.db.selectFrom('files').select(['id', 'kind', 'sensitivity', 'content_type', 'created_at']).where('subject_type', '=', 'CP').where('subject_id', '=', id).where('status', '=', 'AKTIF').execute();
    } else if (type === 'PENGAJUAN') {
      const r = await this.db.selectFrom('aid_requests').innerJoin('organizations', 'organizations.id', 'aid_requests.organization_id').innerJoin('catalog_items', 'catalog_items.id', 'aid_requests.catalog_item_id').selectAll('aid_requests').select(['organizations.name as org_name', 'organizations.status as org_status', 'catalog_items.name as item_name', 'catalog_items.unit']).where('aid_requests.id', '=', id).executeTakeFirstOrThrow();
      data = { organization: { id: r.organization_id, name: r.org_name, status: r.org_status }, item: { id: r.catalog_item_id, name: r.item_name, unit: r.unit }, qtyRequested: r.qty_requested, qtyFulfilled: r.qty_fulfilled, beneficiaries: r.beneficiaries, vulnerableCount: r.vulnerable_count, vulnerableCountVerified: r.vulnerable_count_verified, urgency: r.urgency, urgencyVerified: r.urgency_verified, reasonText: r.reason_text, firstVerifiedAt: r.first_verified_at };
      files = await this.db.selectFrom('aid_request_attachments').innerJoin('files', 'files.id', 'aid_request_attachments.file_id').select(['files.id', 'files.kind', 'files.sensitivity', 'files.content_type', 'files.created_at']).where('aid_request_id', '=', id).execute();
    } else {
      const d = await this.db.selectFrom('donations').innerJoin('catalog_items', 'catalog_items.id', 'donations.catalog_item_id').innerJoin('districts', 'districts.id', 'donations.pickup_district_id').selectAll('donations').select(['catalog_items.name as item_name', 'districts.name as district_name']).where('donations.id', '=', id).executeTakeFirstOrThrow();
      data = { item: { id: d.catalog_item_id, name: d.item_name }, kind: d.kind, description: d.description, qtyTotal: d.qty_total, condition: d.condition, isHalal: d.is_halal, isSealed: d.is_sealed, bestBefore: d.best_before, pickup: { districtId: d.pickup_district_id, districtName: d.district_name, lat: d.pickup_lat, lng: d.pickup_lng }, readyFrom: d.ready_from, readyUntil: d.ready_until, preferredMethod: d.preferred_method };
      files = await this.db.selectFrom('donation_photos').innerJoin('files', 'files.id', 'donation_photos.file_id').select(['files.id', 'files.kind', 'files.sensitivity', 'files.content_type', 'files.created_at']).where('donation_id', '=', id).execute();
    }
    return { type, id, status: s.status, version: s.version, data, checklist, files, decisions, history };
  }

  async saveChecklist(actor: Actor, type: QueueType, id: string, items: { itemCode: string; result: ChecklistResult; note?: string }[], requestId: string) {
    return this.database.transaction(async (tx) => {
      const s = await this.loadSubject(tx, type, id);
      await assertNoConflict(tx, actor.accountId, s.conflictSubjects);
      const defs = await tx.selectFrom('checklist_definitions').select(['item_code', 'checklist_code']).where('subject_type', '=', type).execute();
      for (const it of items) {
        const def = defs.find((d) => d.item_code === it.itemCode);
        if (!def) throw new AppError('VALIDATION_ERROR', `Butir ${it.itemCode} bukan milik daftar periksa ${type}.`);
        let noteRef: string | null = null;
        if (it.note) noteRef = (await this.audit.writeChange(tx, OBJECT_TYPE[type], id, { freeText: { note: it.note }, subjectAccountIds: s.ownerAccountId ? [s.ownerAccountId] : [] })).id;
        await tx.insertInto('checklist_results').values({ subject_type: type, subject_id: id, checklist_code: def.checklist_code, item_code: it.itemCode, result: it.result, checked_by: actor.accountId, note_ref: noteRef }).execute();
      }
      await this.audit.record(tx, { actor: auditActorOf(actor), action: 'CHECKLIST_RECORDED', objectType: OBJECT_TYPE[type], objectId: type === 'DONATUR' ? null : id, personAccountId: type === 'DONATUR' ? id : null, requestId, reasonCode: items.map((i) => i.itemCode).join(',').slice(0, 40) });
      return { checklist: await this.latestChecklist(tx, type, id) };
    });
  }

  /** Butir wajib yang belum LOLOS (aturan WAJIB_BILA_* dievaluasi dari konteks). */
  async incompleteItems(tx: Tx, type: QueueType, id: string, ctx: { isFood?: boolean; ktpRequired?: boolean; notRecommended?: boolean }): Promise<string[]> {
    const list = await this.latestChecklist(tx, type as VerificationSubject, id);
    const missing: string[] = [];
    for (const c of list) {
      const applies =
        c.rule === 'WAJIB' ||
        (c.rule === 'WAJIB_BILA_MAKANAN' && ctx.isFood) ||
        (c.rule === 'WAJIB_BILA_TERPICU' && ctx.ktpRequired) ||
        (c.rule === 'WAJIB_BILA_BUKAN_REKOMENDASI' && ctx.notRecommended);
      if (applies && c.result !== 'LOLOS') missing.push(c.itemCode);
    }
    return missing;
  }

  async decide(actor: Actor, type: QueueType, id: string, decision: VerificationDecision, reasonCode: string | undefined, reasonText: string | undefined, version: number | undefined, requestId: string) {
    if (decision !== 'TERVERIFIKASI' && (!reasonCode || !reasonText)) {
      throw new AppError('VALIDATION_ERROR', 'Alasan wajib untuk keputusan selain TERVERIFIKASI.', [{ field: 'reasonText', message: 'wajib' }]);
    }
    const cfg = await this.config.active(this.db);
    return this.database.transaction(async (tx) => {
      const s = await this.loadSubject(tx, type, id, true);
      await assertNoConflict(tx, actor.accountId, s.conflictSubjects);
      assertVersion(s.version, version);
      const t = TRANSITIONS[type];
      const allowedFrom = decision === 'DITOLAK' ? [...t.pending, 'PERLU_REVISI'] : t.pending;
      if (!allowedFrom.includes(s.status)) throw new AppError('TRANSITION_NOT_ALLOWED', undefined, { currentStatus: s.status, transition: t.codes[decision] });
      const now = this.clock.now();
      if (decision === 'TERVERIFIKASI') {
        let ktpRequired = false;
        if (type === 'DONATUR') ktpRequired = (await tx.selectFrom('donor_profiles').select('ktp_required').where('account_id', '=', id).executeTakeFirstOrThrow()).ktp_required;
        if (type === 'ORGANISASI') {
          // CK-ORG-05 dinilai sistem dari data (BR-19).
          const p = await tx.selectFrom('cp_memberships').select('status').where('organization_id', '=', id).where('role', '=', 'PRIMARY').where('status', 'not in', ['NONAKTIF']).executeTakeFirst();
          if (p?.status !== 'TERVERIFIKASI') throw new AppError('PRIMARY_CP_NOT_VERIFIED');
          await tx.insertInto('checklist_results').values({ subject_type: 'ORGANISASI', subject_id: id, checklist_code: 'CK-ORG', item_code: 'CK-ORG-05', result: 'LOLOS', checked_by: null }).execute();
        }
        const missing = await this.incompleteItems(tx, type, id, { isFood: s.isFood, ktpRequired });
        if (missing.length) throw new AppError('CHECKLIST_INCOMPLETE', undefined, { missing });
      }
      const reasonRef = reasonText ? (await this.audit.writeChange(tx, OBJECT_TYPE[type], id, { freeText: { reason: reasonText }, subjectAccountIds: s.ownerAccountId ? [s.ownerAccountId] : [] })).id : null;
      const appealWindow = decision === 'DITOLAK' ? addMs(now, cfg.params.appealWindowDays * DAY) : null;
      const dec = await tx.insertInto('verification_decisions').values({ subject_type: type, subject_id: id, decision, reason_code: reasonCode ?? null, reason_ref: reasonRef, decided_by: actor.accountId, appeal_window_ends_at: appealWindow }).returning('id').executeTakeFirstOrThrow();
      const to = decision;
      let notifyAccount: string | null = s.ownerAccountId;
      let extra: Record<string, unknown> = {};
      if (type === 'DONATUR') {
        await tx.updateTable('donor_profiles').set({ verification_status: to, verified_at: to === 'TERVERIFIKASI' ? now : null, version: sql`version + 1` }).where('account_id', '=', id).execute();
      } else if (type === 'ORGANISASI') {
        await tx.updateTable('organizations').set({ status: to, verified_at: to === 'TERVERIFIKASI' ? now : null, version: sql`version + 1` }).where('id', '=', id).execute();
        notifyAccount = (await tx.selectFrom('cp_memberships').select('account_id').where('organization_id', '=', id).where('role', '=', 'PRIMARY').where('status', '<>', 'NONAKTIF').executeTakeFirst())?.account_id ?? null;
      } else if (type === 'CP') {
        await tx.updateTable('cp_memberships').set({ status: to, verified_at: to === 'TERVERIFIKASI' ? now : null, version: sql`version + 1` }).where('id', '=', id).execute();
      } else if (type === 'PENGAJUAN') {
        const r = await tx.selectFrom('aid_requests').select(['first_verified_at', 'urgency', 'urgency_verified', 'vulnerable_count', 'vulnerable_count_verified', 'created_by_membership_id']).where('id', '=', id).executeTakeFirstOrThrow();
        const set: Record<string, unknown> = { status: to, version: sql`version + 1` };
        if (to === 'TERVERIFIKASI') {
          if (!r.first_verified_at) set.first_verified_at = now;
          if (!r.urgency_verified) set.urgency_verified = r.urgency;
          if (r.vulnerable_count_verified === null) set.vulnerable_count_verified = r.vulnerable_count;
        }
        await tx.updateTable('aid_requests').set(set).where('id', '=', id).execute();
        if (to === 'TERVERIFIKASI') {
          const snap = await this.scoring.snapshot(tx, id, 'VERIFIKASI', now);
          extra = { score: { snapshotId: snap.snapshotId, sStored: snap.result.sStored, sDisplay: snap.result.sDisplay } };
        }
        notifyAccount = (await tx.selectFrom('cp_memberships').select('account_id').where('id', '=', r.created_by_membership_id).executeTakeFirst())?.account_id ?? null;
      } else {
        await tx.updateTable('donations').set({ status: to, verified_at: to === 'TERVERIFIKASI' ? now : null, version: sql`version + 1` }).where('id', '=', id).execute();
      }
      await this.transitions.record(tx, {
        objectType: OBJECT_TYPE[type], objectId: id, personAccountId: type === 'DONATUR' || type === 'CP' ? s.ownerAccountId : null,
        from: s.status, to, code: t.codes[decision], action: t.actions[decision], actor: auditActorOf(actor), reasonCode: reasonCode ?? null, requestId,
      });
      if (notifyAccount) {
        const label = { TERVERIFIKASI: 'terverifikasi', PERLU_REVISI: 'perlu perbaikan', DITOLAK: 'ditolak' }[decision];
        await this.outbox.emit(tx, 'VERIFICATION_DECIDED', OBJECT_TYPE[type], id, [{ accountId: notifyAccount, title: 'Hasil verifikasi', body: `Status ${type.toLowerCase()} Anda: ${label}.`, linkType: OBJECT_TYPE[type], linkId: id, whatsapp: true }]);
      }
      return { id, type, status: to, decisionId: dec.id, appealWindowEndsAt: appealWindow, ...extra };
    });
  }

  async requestKtp(actor: Actor, donorId: string, indicator: 'a' | 'b' | 'c' | 'd', requestId: string) {
    return this.database.transaction(async (tx) => {
      const s = await this.loadSubject(tx, 'DONATUR', donorId, true);
      await assertNoConflict(tx, actor.accountId, s.conflictSubjects);
      if (s.status !== 'MENUNGGU_VERIFIKASI') throw new AppError('TRANSITION_NOT_ALLOWED', undefined, { currentStatus: s.status, transition: 'T-DON-03' });
      await tx.updateTable('donor_profiles').set({ verification_status: 'PERLU_REVISI', ktp_required: true, ktp_indicator: indicator, version: sql`version + 1` }).where('account_id', '=', donorId).execute();
      await tx.insertInto('verification_decisions').values({ subject_type: 'DONATUR', subject_id: donorId, decision: 'PERLU_REVISI', reason_code: `KTP_DIMINTA_${indicator.toUpperCase()}`, decided_by: actor.accountId }).execute();
      await this.transitions.record(tx, { objectType: 'DONOR_PROFILE', objectId: donorId, personAccountId: donorId, from: s.status, to: 'PERLU_REVISI', code: 'T-DON-03', action: 'DONOR_KTP_REQUESTED', actor: auditActorOf(actor), reasonCode: `CK-DON-05-${indicator}`, requestId });
      await this.outbox.emit(tx, 'KTP_REQUESTED', 'DONOR_PROFILE', donorId, [{ accountId: donorId, title: 'Verifikasi tambahan', body: 'Mohon unggah foto KTP untuk melanjutkan verifikasi Donatur.', linkType: 'DONOR_PROFILE', linkId: donorId, whatsapp: true }]);
      return { donorId, status: 'PERLU_REVISI', ktpRequired: true, indicator };
    });
  }

  /** Kalibrasi urgensi / jumlah rentan oleh Admin (FR-110). Ditolak bila DALAM_PROSES (BR-30). */
  async calibrate(actor: Actor, aidRequestId: string, dto: { urgencyVerified?: 'MENDESAK' | 'MINGGU_INI' | 'REGULER'; vulnerableCountVerified?: number; reason: string; version?: number }, requestId: string) {
    return this.database.transaction(async (tx) => {
      const r = await tx.selectFrom('aid_requests').selectAll().where('id', '=', aidRequestId).forUpdate().executeTakeFirst();
      if (!r) throw notFound('Pengajuan');
      await assertNoConflict(tx, actor.accountId, [{ type: 'PENGAJUAN', id: r.id }, { type: 'ORGANISASI', id: r.organization_id }]);
      assertVersion(r.version, dto.version);
      if (!['DIAJUKAN', 'TERVERIFIKASI'].includes(r.status)) throw new AppError('TRANSITION_NOT_ALLOWED', 'Kalibrasi tidak dapat dilakukan saat pengajuan sedang diproses.', { currentStatus: r.status, transition: 'KALIBRASI' });
      if (dto.vulnerableCountVerified !== undefined && dto.vulnerableCountVerified > r.beneficiaries) throw new AppError('VALIDATION_ERROR', 'Jumlah rentan melebihi jumlah penerima manfaat.');
      const changes = [];
      const set: Record<string, unknown> = { version: sql`version + 1` };
      if (dto.urgencyVerified) { set.urgency_verified = dto.urgencyVerified; changes.push({ field: 'urgencyVerified', old: r.urgency_verified, new: dto.urgencyVerified }); }
      if (dto.vulnerableCountVerified !== undefined) { set.vulnerable_count_verified = dto.vulnerableCountVerified; changes.push({ field: 'vulnerableCountVerified', old: r.vulnerable_count_verified, new: dto.vulnerableCountVerified }); }
      await tx.updateTable('aid_requests').set(set).where('id', '=', r.id).execute();
      await this.audit.record(tx, { actor: auditActorOf(actor), action: 'SCORE_CALIBRATED', objectType: 'AID_REQUEST', objectId: r.id, requestId, change: { fieldChanges: changes, freeText: { reason: dto.reason } } });
      let snapshot = null;
      if (r.status === 'TERVERIFIKASI') {
        const snap = await this.scoring.snapshot(tx, r.id, 'KALIBRASI', this.clock.now());
        snapshot = { snapshotId: snap.snapshotId, ...snap.result };
      }
      return { aidRequestId: r.id, urgencyVerified: dto.urgencyVerified ?? r.urgency_verified, vulnerableCountVerified: dto.vulnerableCountVerified ?? r.vulnerable_count_verified, snapshot };
    });
  }

  // ------------------------------------------------------------------ Tanda (FR-106) & penangguhan (FR-133)
  async setFlag(actor: Actor, subjectType: FlagSubject, subjectId: string, kind: FlagKind, reasonCode: string, requestId: string) {
    return this.database.transaction(async (tx) => {
      const row = await tx.insertInto('flags').values({ subject_type: subjectType, subject_id: subjectId, kind, reason_code: reasonCode, set_by: actor.accountId }).returning(['id', 'set_at']).executeTakeFirstOrThrow();
      await this.audit.record(tx, { actor: auditActorOf(actor), action: 'FLAG_SET', objectType: subjectType, objectId: subjectId, reasonCode: `${kind}:${reasonCode}`.slice(0, 40), requestId });
      let cancelled = 0;
      // FR-122: tanda DICURIGAI membatalkan matching yang belum disetujui Donatur.
      if (kind === 'DICURIGAI') {
        if (subjectType === 'ORGANISASI') cancelled = await this.matchCancel.cancelPendingForOrganization(tx, subjectId, 'DITANDAI', auditActorOf(actor), requestId);
        if (subjectType === 'DONATUR') cancelled = await this.matchCancel.cancelPendingForDonor(tx, subjectId, 'DITANDAI', auditActorOf(actor), requestId);
        if (subjectType === 'HIBAH') {
          const m = await tx.selectFrom('matches').select('id').where('donation_id', '=', subjectId).where('status', '=', 'DICOCOKKAN').executeTakeFirst();
          if (m && (await this.matchCancel.endPendingMatch(tx, m.id, 'DIBATALKAN', 'DITANDAI', auditActorOf(actor), requestId))) cancelled++;
        }
      }
      return { id: row.id, subjectType, subjectId, kind, setAt: row.set_at, cancelledMatches: cancelled };
    });
  }

  async clearFlag(actor: Actor, flagId: string, requestId: string): Promise<void> {
    await this.database.transaction(async (tx) => {
      const f = await tx.updateTable('flags').set({ cleared_by: actor.accountId, cleared_at: this.clock.now() }).where('id', '=', flagId).where('cleared_at', 'is', null).returning(['subject_type', 'subject_id', 'kind']).executeTakeFirst();
      if (!f) throw notFound('Tanda');
      await this.audit.record(tx, { actor: auditActorOf(actor), action: 'FLAG_CLEARED', objectType: f.subject_type, objectId: f.subject_id, reasonCode: f.kind, requestId });
    });
  }

  async suspend(actor: Actor, subjectType: 'DONATUR' | 'ORGANISASI', subjectId: string, reason: string, reinstate: boolean, requestId: string) {
    return this.database.transaction(async (tx) => {
      await assertNoConflict(tx, actor.accountId, [{ type: subjectType, id: subjectId }]);
      const s = await this.loadSubject(tx, subjectType, subjectId, true);
      const from = reinstate ? 'DITANGGUHKAN' : 'TERVERIFIKASI';
      const to = reinstate ? 'TERVERIFIKASI' : 'DITANGGUHKAN';
      if (s.status !== from) throw new AppError('TRANSITION_NOT_ALLOWED', undefined, { currentStatus: s.status, transition: subjectType === 'DONATUR' ? (reinstate ? 'T-DON-08' : 'T-DON-07') : reinstate ? 'T-ORG-08b' : 'T-ORG-08' });
      if (subjectType === 'DONATUR') await tx.updateTable('donor_profiles').set({ verification_status: to, version: sql`version + 1` }).where('account_id', '=', subjectId).execute();
      else await tx.updateTable('organizations').set({ status: to, version: sql`version + 1` }).where('id', '=', subjectId).execute();
      const code = subjectType === 'DONATUR' ? (reinstate ? 'T-DON-08' : 'T-DON-07') : reinstate ? 'T-ORG-08b' : 'T-ORG-08';
      await this.transitions.record(tx, { objectType: subjectType === 'DONATUR' ? 'DONOR_PROFILE' : 'ORGANIZATION', objectId: subjectId, personAccountId: subjectType === 'DONATUR' ? subjectId : null, from, to, code, action: reinstate ? `${subjectType === 'DONATUR' ? 'DONOR' : 'ORG'}_REINSTATED` : `${subjectType === 'DONATUR' ? 'DONOR' : 'ORG'}_SUSPENDED`, actor: auditActorOf(actor), requestId, change: { freeText: { reason } } });
      let cancelled = 0;
      let heldShipments = 0;
      if (!reinstate) {
        cancelled = subjectType === 'DONATUR' ? await this.matchCancel.cancelPendingForDonor(tx, subjectId, 'DITANGGUHKAN', auditActorOf(actor), requestId) : await this.matchCancel.cancelPendingForOrganization(tx, subjectId, 'DITANGGUHKAN', auditActorOf(actor), requestId);
        // FR-133: pengiriman pra-DIKIRIM diberi tanda DITAHAN.
        const ships = await tx
          .selectFrom('shipments')
          .innerJoin('matches', 'matches.id', 'shipments.match_id')
          .innerJoin('donations', 'donations.id', 'matches.donation_id')
          .innerJoin('aid_requests', 'aid_requests.id', 'matches.aid_request_id')
          .select('shipments.id')
          .where('shipments.status', 'in', ['MENUNGGU_RINCIAN', 'MENUNGGU_PERSETUJUAN_ONGKIR', 'SIAP_DIKIRIM', 'KURIR_DIPESAN', 'MENUNGGU_PERSETUJUAN_ULANG'])
          .where(subjectType === 'DONATUR' ? 'donations.donor_account_id' : 'aid_requests.organization_id', '=', subjectId)
          .execute();
        for (const sh of ships) {
          const ins = await tx.insertInto('flags').values({ subject_type: 'PENGIRIMAN', subject_id: sh.id, kind: 'DITAHAN', reason_code: 'PENANGGUHAN', set_by: actor.accountId }).onConflict((oc) => oc.doNothing()).returning('id').executeTakeFirst();
          if (ins) heldShipments++;
        }
      }
      return { subjectType, subjectId, status: to, cancelledMatches: cancelled, heldShipments };
    });
  }

  async duplicates(organizationId: string) {
    return this.db
      .selectFrom('org_duplicate_candidates')
      .innerJoin('organizations as x', 'x.id', 'org_duplicate_candidates.other_organization_id')
      .select(['org_duplicate_candidates.id', 'x.id as otherOrganizationId', 'x.name', 'x.status', 'org_duplicate_candidates.reason', 'org_duplicate_candidates.similarity', 'org_duplicate_candidates.reviewed_at as reviewedAt'])
      .where('org_duplicate_candidates.organization_id', '=', organizationId)
      .execute();
  }

  async recordFieldVisit(actor: Actor, dto: { organizationId: string; executor: string; visitedOn: string; result: 'SESUAI' | 'TIDAK_SESUAI' | 'TIDAK_DAPAT_DIKUNJUNGI'; note?: string }, requestId: string) {
    return this.database.transaction(async (tx) => {
      const noteRef = dto.note ? (await this.audit.writeChange(tx, 'ORGANIZATION', dto.organizationId, { freeText: { note: dto.note } })).id : null;
      const row = await tx.insertInto('field_visits').values({ organization_id: dto.organizationId, executor: dto.executor, visited_on: dto.visitedOn, result: dto.result, note_ref: noteRef, recorded_by: actor.accountId }).returning(['id', 'created_at']).executeTakeFirstOrThrow();
      await this.audit.record(tx, { actor: auditActorOf(actor), action: 'FIELD_VISIT_RECORDED', objectType: 'ORGANIZATION', objectId: dto.organizationId, reasonCode: dto.result, requestId });
      return { id: row.id, ...dto, recordedAt: row.created_at };
    });
  }
}
