import { Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { AppError, notFound } from '../../common/errors/app-error';
import { decodeCursor, toPage } from '../../common/pagination/pagination';
import type { Actor } from '../../common/request-context';
import { assertVersion } from '../../common/utils/guards';
import { DatabaseService, Db, Tx } from '../../database/database.service';
import { Clock } from '../../infrastructure/clock/clock';
import { AuditActorRef } from '../audit/audit.service';
import { displayStep } from '../domain/display-step';
import { MatchCancellationService } from '../domain/match-cancellation.service';
import { FilesService } from '../files/files.service';
import { computeScore, roundHalfUp } from '../matching/scoring';
import { ScoringService } from '../matching/scoring.service';
import { BusinessConfigService } from '../platform/business-config.service';
import { TransitionsService } from '../platform/transitions.service';
import type { AidRequestDraftDto, CreateAidRequestDto, ReviseAidRequestDto } from './aid-requests.dto';

export const ACTIVE_REQUEST_STATUSES = ['DIAJUKAN', 'PERLU_REVISI', 'TERVERIFIKASI', 'DALAM_PROSES'] as const;
const URGENCY_LABEL: Record<string, string> = { MENDESAK: 'Mendesak', MINGGU_INI: 'Minggu ini', REGULER: 'Reguler' };

/** Cocokkan kata terlarang (FR-087): batas kata, tidak peka huruf besar/kecil. */
export async function findBlockedWords(db: Db | Tx, ...texts: string[]): Promise<string[]> {
  const words = await db.selectFrom('blocked_words').select('word').where('active', '=', true).execute();
  const hay = ` ${texts.join(' ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  return words.map((w) => w.word.toLowerCase()).filter((w) => hay.includes(` ${w} `));
}

@Injectable()
export class AidRequestsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly clock: Clock,
    private readonly transitions: TransitionsService,
    private readonly files: FilesService,
    private readonly config: BusinessConfigService,
    private readonly scoring: ScoringService,
    private readonly matchCancel: MatchCancellationService,
  ) {}

  private get db(): Db {
    return this.database.db;
  }

  private cpActor(actor: Actor): AuditActorRef {
    return { accountId: actor.accountId, role: actor.membership?.role === 'PRIMARY' ? 'CP_UTAMA' : 'CP_OPERASIONAL' };
  }

  private async validateDraft(db: Db | Tx, dto: AidRequestDraftDto): Promise<void> {
    if (dto.vulnerableCount > dto.beneficiaries) throw new AppError('VALIDATION_ERROR', 'Jumlah rentan tidak boleh melebihi jumlah penerima manfaat.', [{ field: 'vulnerableCount', message: '≤ beneficiaries' }]);
    const item = await db.selectFrom('catalog_items').select(['id', 'active']).where('id', '=', dto.catalogItemId).executeTakeFirst();
    if (!item?.active) throw new AppError('VALIDATION_ERROR', 'Item katalog tidak ditemukan atau tidak aktif.', [{ field: 'catalogItemId', message: 'tidak aktif' }]);
    const blocked = await findBlockedWords(db, dto.reasonText);
    if (blocked.length) throw new AppError('BLOCKED_WORDS', undefined, { words: blocked });
  }

  async create(actor: Actor, dto: CreateAidRequestDto, requestId: string) {
    const m = actor.membership!;
    if (m.organizationStatus !== 'TERVERIFIKASI') throw new AppError('FORBIDDEN', 'Organisasi belum terverifikasi.');
    await this.validateDraft(this.db, dto);
    const cfg = await this.config.active(this.db);
    return this.database.transaction(async (tx) => {
      // Kunci organisasi agar dua permintaan paralel tidak melampaui kuota (urutan kunci: organizations dulu).
      const org = await tx.selectFrom('organizations').select(['id', 'status']).where('id', '=', m.organizationId).forUpdate().executeTakeFirstOrThrow();
      if (org.status !== 'TERVERIFIKASI') throw new AppError('FORBIDDEN', 'Organisasi belum terverifikasi.');
      const active = await tx.selectFrom('aid_requests').select(sql<number>`count(*)::int`.as('n')).where('organization_id', '=', org.id).where('status', 'in', [...ACTIVE_REQUEST_STATUSES]).executeTakeFirstOrThrow();
      // FR-014: kuota penuh → pakai pengecualian dari banding KEBUTUHAN_MENDESAK yang DITERIMA dan belum dipakai (satu pengajuan).
      let quotaExceptionAppealId: string | null = null;
      if (active.n >= cfg.params.quotaActiveRequests) {
        const exc = await tx.selectFrom('appeals').select('id').where('type', '=', 'KEBUTUHAN_MENDESAK').where('subject_type', '=', 'ORGANISASI').where('subject_id', '=', org.id).where('status', '=', 'DITERIMA').where('quota_exception_used', '=', false).orderBy('decided_at').limit(1).forUpdate().executeTakeFirst();
        if (!exc) throw new AppError('QUOTA_EXCEEDED', undefined, { active: active.n, limit: cfg.params.quotaActiveRequests, appealType: 'KEBUTUHAN_MENDESAK' });
        await tx.updateTable('appeals').set({ quota_exception_used: true, version: sql`version + 1` }).where('id', '=', exc.id).execute();
        quotaExceptionAppealId = exc.id;
      }
      const ids = dto.attachmentFileIds ?? [];
      await this.files.assertAttachable(tx, actor.accountId, ids, 'DOK_PENGAJUAN');
      const row = await tx
        .insertInto('aid_requests')
        .values({
          organization_id: org.id,
          created_by_membership_id: m.id,
          catalog_item_id: dto.catalogItemId,
          qty_requested: dto.qtyRequested,
          beneficiaries: dto.beneficiaries,
          vulnerable_count: dto.vulnerableCount,
          urgency: dto.urgency,
          reason_text: dto.reasonText.trim(),
          honesty_declared_at: this.clock.now(),
          quota_exception_appeal_id: quotaExceptionAppealId,
        })
        .returning(['id', 'status', 'version'])
        .executeTakeFirstOrThrow();
      for (const f of ids) {
        await tx.insertInto('aid_request_attachments').values({ aid_request_id: row.id, file_id: f }).execute();
        await tx.updateTable('files').set({ subject_type: 'PENGAJUAN', subject_id: row.id }).where('id', '=', f).execute();
      }
      await this.transitions.record(tx, { objectType: 'AID_REQUEST', objectId: row.id, from: null, to: 'DIAJUKAN', code: 'T-REQ-01', action: 'REQUEST_SUBMITTED', actor: this.cpActor(actor), requestId });
      return { id: row.id, status: row.status, displayStep: displayStep(row.status, null, null), version: row.version, quota: { active: active.n + 1, limit: cfg.params.quotaActiveRequests, exceptionAppealId: quotaExceptionAppealId } };
    });
  }

  /** Pratinjau kartu yang dilihat Donatur saat dicocokkan (FR-016) + skor indikatif. Tidak menyimpan apa pun. */
  async preview(actor: Actor, dto: AidRequestDraftDto) {
    await this.validateDraft(this.db, dto);
    const cfg = await this.config.active(this.db);
    const now = this.clock.now();
    const org = await this.db.selectFrom('organizations').innerJoin('org_categories', 'org_categories.code', 'organizations.category_code').innerJoin('districts', 'districts.id', 'organizations.district_id').select(['org_categories.label', 'organizations.category_other', 'districts.name as district']).where('organizations.id', '=', actor.membership!.organizationId).executeTakeFirstOrThrow();
    const item = await this.db.selectFrom('catalog_items').select(['name', 'unit']).where('id', '=', dto.catalogItemId).executeTakeFirstOrThrow();
    const n90 = await this.scoring.n90(this.db, actor.membership!.organizationId, now, cfg.params.pWindowDays);
    const score = computeScore({ urgency: dto.urgency, beneficiaries: dto.beneficiaries, vulnerable: dto.vulnerableCount, firstVerifiedAt: now.toISOString(), n90 }, cfg.params, now);
    return {
      donorCard: {
        item: { name: item.name, unit: item.unit },
        qtyRequested: dto.qtyRequested,
        urgencyLabel: URGENCY_LABEL[dto.urgency],
        organization: { category: org.category_other ?? org.label, districtName: org.district },
        beneficiaries: dto.beneficiaries,
        reasonText: dto.reasonText,
      },
      indicativeScore: { sDisplay: score.sDisplay, note: 'Indikatif; nilai resmi dihitung saat verifikasi Admin (urgensi/rentan dapat dikalibrasi).' },
    };
  }

  private async latestScore(db: Db | Tx, ids: string[]) {
    if (!ids.length) return new Map<string, { sStored: string; sDisplay: number }>();
    const rows = await db
      .selectFrom('score_snapshots')
      .select(['aid_request_id', 's_stored'])
      .distinctOn('aid_request_id')
      .where('aid_request_id', 'in', ids)
      .orderBy('aid_request_id')
      .orderBy('created_at', 'desc')
      .execute();
    return new Map(rows.map((r) => [r.aid_request_id, { sStored: r.s_stored, sDisplay: roundHalfUp(r.s_stored, 0).toNumber() }]));
  }

  private async activeFlow(db: Db | Tx, ids: string[]) {
    if (!ids.length) return new Map<string, { matchStatus: string | null; shipmentStatus: string | null; shipmentId: string | null }>();
    const rows = await db
      .selectFrom('matches')
      .leftJoin('shipments', 'shipments.match_id', 'matches.id')
      .select(['matches.aid_request_id', 'matches.status as match_status', 'shipments.status as shipment_status', 'shipments.id as shipment_id'])
      .distinctOn('matches.aid_request_id')
      .where('matches.aid_request_id', 'in', ids)
      .orderBy('matches.aid_request_id')
      .orderBy('matches.created_at', 'desc')
      .execute();
    return new Map(rows.map((r) => [r.aid_request_id, { matchStatus: r.match_status, shipmentStatus: r.shipment_status, shipmentId: r.shipment_id }]));
  }

  async listForOrganization(actor: Actor, q: { cursor?: string; limit?: number; status?: string }) {
    const limit = q.limit ?? 20;
    const c = decodeCursor(q.cursor);
    let query = this.db
      .selectFrom('aid_requests')
      .innerJoin('catalog_items', 'catalog_items.id', 'aid_requests.catalog_item_id')
      .select(['aid_requests.id', 'aid_requests.status', 'aid_requests.qty_requested', 'aid_requests.qty_fulfilled', 'aid_requests.urgency', 'aid_requests.created_at', 'aid_requests.version', 'catalog_items.name as item_name', 'catalog_items.unit'])
      .where('aid_requests.organization_id', '=', actor.membership!.organizationId);
    if (q.status) query = query.where('aid_requests.status', '=', q.status as never);
    if (c) query = query.where((eb) => eb.or([eb('aid_requests.created_at', '<', new Date(c.t)), eb.and([eb('aid_requests.created_at', '=', new Date(c.t)), eb('aid_requests.id', '<', c.id)])]));
    const rows = await query.orderBy('aid_requests.created_at', 'desc').orderBy('aid_requests.id', 'desc').limit(limit + 1).execute();
    const page = toPage(rows, limit, (r) => ({ t: r.created_at.toISOString(), id: r.id }));
    const ids = page.items.map((r) => r.id);
    const [scores, flows] = await Promise.all([this.latestScore(this.db, ids), this.activeFlow(this.db, ids)]);
    const items = page.items.map((r) => {
      const f = flows.get(r.id);
      return {
        id: r.id,
        item: { name: r.item_name, unit: r.unit },
        qtyRequested: r.qty_requested,
        qtyFulfilled: r.qty_fulfilled,
        urgency: r.urgency,
        status: r.status,
        displayStep: displayStep(r.status, f?.matchStatus ?? null, f?.shipmentStatus ?? null, { fulfilled: r.qty_fulfilled, requested: r.qty_requested }),
        sDisplay: scores.get(r.id)?.sDisplay ?? null,
        activeShipmentId: f?.shipmentId ?? null,
        createdAt: r.created_at,
        version: r.version,
      };
    });
    return Object.assign(page, { items });
  }

  async detail(actor: Actor, id: string) {
    const r = await this.db
      .selectFrom('aid_requests')
      .innerJoin('catalog_items', 'catalog_items.id', 'aid_requests.catalog_item_id')
      .selectAll('aid_requests')
      .select(['catalog_items.name as item_name', 'catalog_items.unit'])
      .where('aid_requests.id', '=', id)
      .executeTakeFirst();
    const isAdmin = actor.activeRole === 'ADMIN';
    if (!r || (!isAdmin && r.organization_id !== actor.membership?.organizationId)) throw notFound('Pengajuan');
    const [scores, flows] = await Promise.all([this.latestScore(this.db, [id]), this.activeFlow(this.db, [id])]);
    const f = flows.get(id);
    const attachments = await this.db.selectFrom('aid_request_attachments').innerJoin('files', 'files.id', 'aid_request_attachments.file_id').select(['files.id', 'files.content_type', 'files.created_at']).where('aid_request_id', '=', id).execute();
    const lastDecision = await this.db.selectFrom('verification_decisions').select(['decision', 'reason_code', 'decided_at', 'appeal_window_ends_at']).where('subject_type', '=', 'PENGAJUAN').where('subject_id', '=', id).orderBy('decided_at', 'desc').executeTakeFirst();
    const history = await this.db.selectFrom('status_transitions').select(['from_status', 'to_status', 'transition_code', 'at']).where('object_type', '=', 'AID_REQUEST').where('object_id', '=', id).orderBy('at').execute();
    return {
      id: r.id,
      organizationId: r.organization_id,
      item: { id: r.catalog_item_id, name: r.item_name, unit: r.unit },
      qtyRequested: r.qty_requested,
      qtyFulfilled: r.qty_fulfilled,
      beneficiaries: r.beneficiaries,
      vulnerableCount: r.vulnerable_count,
      vulnerableCountVerified: r.vulnerable_count_verified,
      urgency: r.urgency,
      urgencyVerified: r.urgency_verified,
      reasonText: r.reason_text,
      status: r.status,
      displayStep: displayStep(r.status, f?.matchStatus ?? null, f?.shipmentStatus ?? null, { fulfilled: r.qty_fulfilled, requested: r.qty_requested }),
      score: scores.get(id) ?? null,
      activeShipmentId: f?.shipmentId ?? null,
      firstVerifiedAt: r.first_verified_at,
      attachments: attachments.map((a) => ({ id: a.id, contentType: a.content_type, uploadedAt: a.created_at })),
      lastDecision: lastDecision ? { decision: lastDecision.decision, reasonCode: lastDecision.reason_code, decidedAt: lastDecision.decided_at, appealWindowEndsAt: lastDecision.appeal_window_ends_at } : null,
      history: history.map((h) => ({ from: h.from_status, to: h.to_status, code: h.transition_code, at: h.at })),
      createdAt: r.created_at,
      version: r.version,
    };
  }

  /** Revisi setelah PERLU_REVISI → DIAJUKAN lagi (T-REQ-05b). Kuota tidak bertambah karena pengajuan tetap aktif. */
  async revise(actor: Actor, id: string, dto: ReviseAidRequestDto, requestId: string) {
    await this.validateDraft(this.db, dto);
    return this.database.transaction(async (tx) => {
      const r = await tx.selectFrom('aid_requests').select(['id', 'status', 'version', 'organization_id']).where('id', '=', id).forUpdate().executeTakeFirst();
      if (!r || r.organization_id !== actor.membership!.organizationId) throw notFound('Pengajuan');
      assertVersion(r.version, dto.version);
      if (r.status !== 'PERLU_REVISI') throw new AppError('TRANSITION_NOT_ALLOWED', undefined, { currentStatus: r.status, transition: 'T-REQ-05b' });
      const ids = dto.attachmentFileIds ?? [];
      // Lampiran lama boleh dipertahankan; lampiran baru harus milik pemanggil.
      const existing = await tx.selectFrom('aid_request_attachments').select('file_id').where('aid_request_id', '=', id).execute();
      await this.files.assertAttachable(tx, actor.accountId, ids.filter((f) => !existing.some((x) => x.file_id === f)), 'DOK_PENGAJUAN');
      const old = await tx.selectFrom('aid_requests').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
      await tx
        .updateTable('aid_requests')
        .set({ catalog_item_id: dto.catalogItemId, qty_requested: dto.qtyRequested, beneficiaries: dto.beneficiaries, vulnerable_count: dto.vulnerableCount, vulnerable_count_verified: null, urgency: dto.urgency, urgency_verified: null, reason_text: dto.reasonText.trim(), honesty_declared_at: this.clock.now(), status: 'DIAJUKAN', version: sql`version + 1` })
        .where('id', '=', id)
        .execute();
      await tx.deleteFrom('aid_request_attachments').where('aid_request_id', '=', id).where('file_id', 'not in', ids.length ? ids : ['00000000-0000-0000-0000-000000000000']).execute();
      for (const f of ids) {
        await tx.insertInto('aid_request_attachments').values({ aid_request_id: id, file_id: f }).onConflict((oc) => oc.doNothing()).execute();
        await tx.updateTable('files').set({ subject_type: 'PENGAJUAN', subject_id: id }).where('id', '=', f).execute();
      }
      const fieldChanges = (['catalog_item_id', 'qty_requested', 'beneficiaries', 'vulnerable_count', 'urgency'] as const)
        .map((k) => ({ field: k, old: old[k], new: ({ catalog_item_id: dto.catalogItemId, qty_requested: dto.qtyRequested, beneficiaries: dto.beneficiaries, vulnerable_count: dto.vulnerableCount, urgency: dto.urgency } as Record<string, unknown>)[k] }))
        .filter((c) => c.old !== c.new);
      await this.transitions.record(tx, { objectType: 'AID_REQUEST', objectId: id, from: 'PERLU_REVISI', to: 'DIAJUKAN', code: 'T-REQ-05b', action: 'REQUEST_RESUBMITTED', actor: this.cpActor(actor), requestId, change: { fieldChanges, freeText: old.reason_text !== dto.reasonText.trim() ? { oldReason: old.reason_text, newReason: dto.reasonText.trim() } : undefined } });
      return { id, status: 'DIAJUKAN', displayStep: displayStep('DIAJUKAN', null, null), version: r.version + 1 };
    });
  }

  /** Batalkan (T-REQ-07). Ditolak bila ada matching DISETUJUI_DONATUR (pengiriman berjalan). */
  async cancel(actor: Actor, id: string, reasonCode: string, requestId: string) {
    return this.database.transaction(async (tx) => {
      const r0 = await tx.selectFrom('aid_requests').select(['id', 'organization_id']).where('id', '=', id).executeTakeFirst();
      if (!r0 || r0.organization_id !== actor.membership!.organizationId) throw notFound('Pengajuan');
      const pending = await tx.selectFrom('matches').select(['id', 'status']).where('aid_request_id', '=', id).where('status', 'in', ['DICOCOKKAN', 'DISETUJUI_DONATUR']).executeTakeFirst();
      if (pending?.status === 'DISETUJUI_DONATUR') throw new AppError('ACTIVE_TRANSACTIONS', 'Pengajuan sedang dalam pengiriman; hubungi Admin untuk pembatalan pengiriman.', { types: ['PENGIRIMAN'] });
      let cancelledMatch = false;
      if (pending) cancelledMatch = await this.matchCancel.endPendingMatch(tx, pending.id, 'DIBATALKAN', 'PENGAJUAN_DIBATALKAN', this.cpActor(actor), requestId, { releaseRequest: false });
      const r = await tx.selectFrom('aid_requests').select(['status', 'version']).where('id', '=', id).forUpdate().executeTakeFirstOrThrow();
      if (!['DIAJUKAN', 'PERLU_REVISI', 'TERVERIFIKASI', 'DALAM_PROSES'].includes(r.status)) throw new AppError('TRANSITION_NOT_ALLOWED', undefined, { currentStatus: r.status, transition: 'T-REQ-07' });
      await tx.updateTable('aid_requests').set({ status: 'DIBATALKAN', cancel_reason_code: reasonCode, version: sql`version + 1` }).where('id', '=', id).execute();
      await this.transitions.record(tx, { objectType: 'AID_REQUEST', objectId: id, from: r.status, to: 'DIBATALKAN', code: 'T-REQ-07', action: 'REQUEST_CANCELLED', actor: this.cpActor(actor), reasonCode, requestId });
      return { id, status: 'DIBATALKAN', cancelledMatch };
    });
  }

  /** Daftar untuk Admin (antrean umum / pencarian). */
  async adminList(q: { cursor?: string; limit?: number; status?: string }) {
    const limit = q.limit ?? 20;
    const c = decodeCursor(q.cursor);
    let query = this.db
      .selectFrom('aid_requests')
      .innerJoin('organizations', 'organizations.id', 'aid_requests.organization_id')
      .innerJoin('catalog_items', 'catalog_items.id', 'aid_requests.catalog_item_id')
      .select(['aid_requests.id', 'aid_requests.status', 'aid_requests.urgency', 'aid_requests.qty_requested', 'aid_requests.qty_fulfilled', 'aid_requests.created_at', 'organizations.name as org_name', 'catalog_items.name as item_name']);
    if (q.status) query = query.where('aid_requests.status', '=', q.status as never);
    if (c) query = query.where((eb) => eb.or([eb('aid_requests.created_at', '<', new Date(c.t)), eb.and([eb('aid_requests.created_at', '=', new Date(c.t)), eb('aid_requests.id', '<', c.id)])]));
    const rows = await query.orderBy('aid_requests.created_at', 'desc').orderBy('aid_requests.id', 'desc').limit(limit + 1).execute();
    return toPage(rows.map((r) => ({ id: r.id, status: r.status, urgency: r.urgency, qtyRequested: r.qty_requested, qtyFulfilled: r.qty_fulfilled, organizationName: r.org_name, itemName: r.item_name, createdAt: r.created_at })), limit, (r) => ({ t: r.createdAt.toISOString(), id: r.id }));
  }
}
