import { Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { AppError, notFound } from '../../common/errors/app-error';
import type { Actor } from '../../common/request-context';
import { assertNoConflict, assertVersion } from '../../common/utils/guards';
import { DatabaseService, Db, Tx } from '../../database/database.service';
import type { DonorRejectReason } from '../../database/db.types';
import { Clock, DAY, HOUR, MINUTE, addMs } from '../../infrastructure/clock/clock';
import { CryptoService } from '../../infrastructure/crypto/crypto.service';
import { AuditService, auditActorOf } from '../audit/audit.service';
import { MatchCancellationService } from '../domain/match-cancellation.service';
import { ActiveConfig, BusinessConfigService, BusinessParams } from '../platform/business-config.service';
import { OutboxService } from '../platform/outbox.service';
import { TransitionsService } from '../platform/transitions.service';
import { ALGORITHM_VERSION, CandidateFacts, assertWeights, computeScore, evaluateFilters, haversineKm, rankCandidates, roundHalfUp } from './scoring';
import { ScoringService } from './scoring.service';

const URGENCY_LABEL: Record<string, string> = { MENDESAK: 'Mendesak', MINGGU_INI: 'Minggu ini', REGULER: 'Reguler' };
const BLOCKING_FLAGS = ['DICURIGAI', 'DITAHAN'] as const;

interface DonationFacts {
  id: string; donor_account_id: string; catalog_item_id: string; kind: 'BARANG' | 'MAKANAN'; status: string; qty_total: number; qty_distributed: number;
  best_before: Date | null; pickup_lat: string | null; pickup_lng: string | null; donor_status: string | null; verified_at: Date | null; version: number;
}
interface RequestFacts {
  id: string; organization_id: string; catalog_item_id: string; status: string; qty_requested: number; qty_fulfilled: number; first_verified_at: Date | null;
  org_status: string; org_lat: string; org_lng: string; category: string; district: string; version: number;
}

@Injectable()
export class MatchingService {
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

  private get db(): Db {
    return this.database.db;
  }

  // ------------------------------------------------------------------ Antrean (FR-032)
  async matchQueue() {
    const rows = await this.db
      .selectFrom('donations')
      .innerJoin('catalog_items', 'catalog_items.id', 'donations.catalog_item_id')
      .innerJoin('districts', 'districts.id', 'donations.pickup_district_id')
      .select(['donations.id', 'donations.kind', 'donations.qty_total', 'donations.qty_distributed', 'donations.best_before', 'donations.verified_at', 'donations.preferred_method', 'catalog_items.name as item_name', 'districts.name as district'])
      .where('donations.status', '=', 'TERVERIFIKASI')
      .orderBy(sql`CASE WHEN donations.kind = 'MAKANAN' THEN 0 ELSE 1 END`)
      .orderBy('donations.best_before', 'asc')
      .orderBy('donations.verified_at', 'asc')
      .limit(100)
      .execute();
    return rows.map((r) => ({ donationId: r.id, item: r.item_name, kind: r.kind, qtyAvailable: r.qty_total - r.qty_distributed, bestBefore: r.best_before, verifiedAt: r.verified_at, preferredMethod: r.preferred_method, district: r.district }));
  }

  // ------------------------------------------------------------------ Fakta filter
  private async donationFacts(db: Db | Tx, where: { id?: string; itemId?: string }): Promise<DonationFacts[]> {
    let q = db
      .selectFrom('donations')
      .leftJoin('donor_profiles', 'donor_profiles.account_id', 'donations.donor_account_id')
      .select(['donations.id', 'donations.donor_account_id', 'donations.catalog_item_id', 'donations.kind', 'donations.status', 'donations.qty_total', 'donations.qty_distributed', 'donations.best_before', 'donations.pickup_lat', 'donations.pickup_lng', 'donor_profiles.verification_status as donor_status', 'donations.verified_at', 'donations.version']);
    if (where.id) q = q.where('donations.id', '=', where.id);
    if (where.itemId) q = q.where('donations.catalog_item_id', '=', where.itemId).where('donations.status', 'in', ['TERVERIFIKASI', 'DALAM_PROSES']);
    return (await q.orderBy('donations.id').execute()) as DonationFacts[];
  }

  private async requestFacts(db: Db | Tx, where: { id?: string; itemId?: string }): Promise<RequestFacts[]> {
    let q = db
      .selectFrom('aid_requests')
      .innerJoin('organizations', 'organizations.id', 'aid_requests.organization_id')
      .innerJoin('org_categories', 'org_categories.code', 'organizations.category_code')
      .innerJoin('districts', 'districts.id', 'organizations.district_id')
      .select(['aid_requests.id', 'aid_requests.organization_id', 'aid_requests.catalog_item_id', 'aid_requests.status', 'aid_requests.qty_requested', 'aid_requests.qty_fulfilled', 'aid_requests.first_verified_at', 'organizations.status as org_status', 'organizations.lat as org_lat', 'organizations.lng as org_lng', 'org_categories.label as category', 'districts.name as district', 'aid_requests.version']);
    if (where.id) q = q.where('aid_requests.id', '=', where.id);
    if (where.itemId) q = q.where('aid_requests.catalog_item_id', '=', where.itemId).where('aid_requests.status', 'in', ['TERVERIFIKASI', 'DALAM_PROSES']);
    return (await q.orderBy('aid_requests.id').execute()) as RequestFacts[];
  }

  private async flagged(db: Db | Tx, pairs: { type: string; id: string }[]): Promise<Set<string>> {
    if (!pairs.length) return new Set();
    const rows = await db
      .selectFrom('flags')
      .select(['subject_type', 'subject_id'])
      .where('cleared_at', 'is', null)
      .where('kind', 'in', [...BLOCKING_FLAGS])
      .where((eb) => eb.or(pairs.map((p) => eb.and([eb('subject_type', '=', p.type as never), eb('subject_id', '=', p.id)]))))
      .execute();
    return new Set(rows.map((r) => `${r.subject_type}:${r.subject_id}`));
  }

  private async facts(db: Db | Tx, adminId: string, d: DonationFacts, r: RequestFacts, t: Date, p: BusinessParams, flags: Set<string>): Promise<CandidateFacts> {
    const donorIsCp = await db.selectFrom('cp_memberships').select('id').where('account_id', '=', d.donor_account_id).where('organization_id', '=', r.organization_id).where('status', 'not in', ['NONAKTIF', 'DITOLAK']).executeTakeFirst();
    const conflict = await db
      .selectFrom('admin_conflict_declarations')
      .select('id')
      .where('admin_id', '=', adminId)
      .where('revoked_at', 'is', null)
      .where((eb) => eb.or([eb.and([eb('subject_type', '=', 'ORGANISASI'), eb('subject_id', '=', r.organization_id)]), eb.and([eb('subject_type', '=', 'DONATUR'), eb('subject_id', '=', d.donor_account_id)]), eb.and([eb('subject_type', '=', 'HIBAH'), eb('subject_id', '=', d.id)]), eb.and([eb('subject_type', '=', 'PENGAJUAN'), eb('subject_id', '=', r.id)])]))
      .executeTakeFirst();
    const since = new Date(t.getTime() - p.rejectCooldownDays * DAY);
    const rejected = await db.selectFrom('matches').select('id').where('donation_id', '=', d.id).where('aid_request_id', '=', r.id).where('status', '=', 'DITOLAK_DONATUR').where('decided_at', '>=', since).executeTakeFirst();
    const distanceKm = d.pickup_lat && d.pickup_lng ? haversineKm(d.pickup_lat, d.pickup_lng, r.org_lat, r.org_lng) : '99999.9';
    return {
      aidRequestId: r.id,
      donationId: d.id,
      donationVerified: d.status === 'TERVERIFIKASI',
      donationFlagged: flags.has(`HIBAH:${d.id}`) || flags.has(`DONATUR:${d.donor_account_id}`),
      donorVerified: d.donor_status === 'TERVERIFIKASI',
      requestVerified: r.status === 'TERVERIFIKASI',
      requestRemaining: r.qty_requested - r.qty_fulfilled,
      organizationVerified: r.org_status === 'TERVERIFIKASI',
      requestFlagged: flags.has(`PENGAJUAN:${r.id}`) || flags.has(`ORGANISASI:${r.organization_id}`),
      sameItem: d.catalog_item_id === r.catalog_item_id,
      donorIsCpOfOrg: !!donorIsCp,
      adminConflict: !!conflict,
      distanceKm,
      radiusKm: p.radiusKm[d.kind],
      isFood: d.kind === 'MAKANAN',
      foodHoursLeft: d.best_before ? (d.best_before.getTime() - t.getTime()) / HOUR : null,
      foodMinHours: p.foodMinHoursAtMatch,
      donationAvailable: d.qty_total - d.qty_distributed,
      rejectedRecently: !!rejected,
    };
  }

  // ------------------------------------------------------------------ Kandidat (FR-031, FR-121)
  async createRun(actor: Actor, input: { donationId?: string; aidRequestId?: string }, requestId: string) {
    if (!!input.donationId === !!input.aidRequestId) throw new AppError('VALIDATION_ERROR', 'Isi tepat salah satu: donationId atau aidRequestId.');
    const t = this.clock.now();
    const cfg = await this.config.active(this.db);
    return this.database.transaction(async (tx) => {
      let donations: DonationFacts[];
      let requests: RequestFacts[];
      if (input.donationId) {
        donations = await this.donationFacts(tx, { id: input.donationId });
        if (!donations.length) throw notFound('Hibah');
        if (donations[0].status !== 'TERVERIFIKASI') throw new AppError('TRANSITION_NOT_ALLOWED', 'Hibah tidak berstatus TERVERIFIKASI.', { currentStatus: donations[0].status });
        requests = await this.requestFacts(tx, { itemId: donations[0].catalog_item_id });
      } else {
        requests = await this.requestFacts(tx, { id: input.aidRequestId });
        if (!requests.length) throw notFound('Pengajuan');
        if (requests[0].status !== 'TERVERIFIKASI') throw new AppError('TRANSITION_NOT_ALLOWED', 'Pengajuan tidak berstatus TERVERIFIKASI.', { currentStatus: requests[0].status });
        donations = await this.donationFacts(tx, { itemId: requests[0].catalog_item_id });
      }
      const run = await tx
        .insertInto('candidate_runs')
        .values({ direction: input.donationId ? 'UNTUK_HIBAH' : 'UNTUK_PENGAJUAN', donation_id: input.donationId ?? null, aid_request_id: input.aidRequestId ?? null, evaluated_at: t, config_version_id: cfg.id, algorithm_version: ALGORITHM_VERSION, created_by: actor.accountId, valid_until: addMs(t, cfg.params.candidateRunValidityMinutes * MINUTE) })
        .returning(['id', 'valid_until'])
        .executeTakeFirstOrThrow();
      const flagSubjects = [
        ...donations.flatMap((d) => [{ type: 'HIBAH', id: d.id }, { type: 'DONATUR', id: d.donor_account_id }]),
        ...requests.flatMap((r) => [{ type: 'PENGAJUAN', id: r.id }, { type: 'ORGANISASI', id: r.organization_id }]),
      ];
      const flags = await this.flagged(tx, flagSubjects);
      const snapshots = new Map<string, Awaited<ReturnType<ScoringService['snapshot']>>>();
      const eligible: { key: { aidRequestId: string; sStored: string; distanceKm: string; firstVerifiedAt: string }; d: DonationFacts; r: RequestFacts; alloc: number; snap: Awaited<ReturnType<ScoringService['snapshot']>> }[] = [];
      const excluded: { donationId: string; aidRequestId: string; failedFilters: string[]; distanceKm: string }[] = [];
      for (const d of donations) {
        for (const r of requests) {
          const f = await this.facts(tx, actor.accountId, d, r, t, cfg.params, flags);
          const res = evaluateFilters(f);
          if (!res.eligible) {
            excluded.push({ donationId: d.id, aidRequestId: r.id, failedFilters: res.failed, distanceKm: f.distanceKm });
            await tx.insertInto('candidate_entries').values({ run_id: run.id, donation_id: d.id, aid_request_id: r.id, eligible: false, failed_filters: res.failed, distance_km: f.distanceKm === '99999.9' ? null : f.distanceKm, allocation_qty: null, rank: null, score_snapshot_id: null }).execute();
            continue;
          }
          let snap = snapshots.get(r.id);
          if (!snap) {
            snap = await this.scoring.snapshot(tx, r.id, 'KANDIDAT', t, cfg);
            snapshots.set(r.id, snap);
          }
          // Arah UNTUK_PENGAJUAN: semua kandidat berbagi S yang sama → pemecah seri terakhir memakai ID hibah.
          const tieId = input.donationId ? r.id : d.id;
          eligible.push({ key: { aidRequestId: tieId, sStored: snap.result.sStored, distanceKm: f.distanceKm, firstVerifiedAt: snap.inputs.firstVerifiedAt }, d, r, alloc: res.allocation, snap });
        }
      }
      const ranked = rankCandidates(eligible.map((e) => ({ ...e.key, e }))).map((x) => x.e);
      const candidates = [];
      let rank = 0;
      for (const e of ranked) {
        rank++;
        await tx.insertInto('candidate_entries').values({ run_id: run.id, donation_id: e.d.id, aid_request_id: e.r.id, eligible: true, failed_filters: [], distance_km: e.key.distanceKm, allocation_qty: e.alloc, rank, score_snapshot_id: e.snap.snapshotId }).execute();
        candidates.push({
          rank,
          recommended: rank === 1,
          donationId: e.d.id,
          aidRequestId: e.r.id,
          organization: { category: e.r.category, districtName: e.r.district },
          distanceKm: e.key.distanceKm,
          allocationQty: e.alloc,
          score: { u: e.snap.result.u, k: e.snap.result.k, l: e.snap.result.l, p: e.snap.result.p, sExact: e.snap.result.sExact, sStored: e.snap.result.sStored, sDisplay: e.snap.result.sDisplay, snapshotId: e.snap.snapshotId },
          explanation: e.snap.result.explanation,
        });
      }
      await this.audit.record(tx, { actor: auditActorOf(actor), action: 'CANDIDATES_COMPUTED', objectType: 'CANDIDATE_RUN', objectId: run.id, requestId, reasonCode: `${candidates.length}/${excluded.length}` });
      return { candidateRunId: run.id, evaluatedAt: t, algorithmVersion: ALGORITHM_VERSION, configVersion: cfg.version, validUntil: run.valid_until, assumptions: cfg.assumptions, candidates, excluded };
    });
  }

  async getRun(id: string) {
    const run = await this.db.selectFrom('candidate_runs').innerJoin('config_versions', 'config_versions.id', 'candidate_runs.config_version_id').selectAll('candidate_runs').select('config_versions.version as config_version').where('candidate_runs.id', '=', id).executeTakeFirst();
    if (!run) throw notFound('Hasil kandidat');
    const entries = await this.db
      .selectFrom('candidate_entries')
      .leftJoin('score_snapshots', 'score_snapshots.id', 'candidate_entries.score_snapshot_id')
      .select(['candidate_entries.donation_id', 'candidate_entries.aid_request_id', 'candidate_entries.rank', 'candidate_entries.eligible', 'candidate_entries.failed_filters', 'candidate_entries.distance_km', 'candidate_entries.allocation_qty', 'score_snapshots.id as snapshot_id', 'score_snapshots.u', 'score_snapshots.k', 'score_snapshots.l', 'score_snapshots.p', 'score_snapshots.s_exact', 'score_snapshots.s_stored'])
      .where('run_id', '=', id)
      .orderBy(sql`candidate_entries.rank NULLS LAST`)
      .execute();
    return {
      candidateRunId: run.id,
      direction: run.direction,
      evaluatedAt: run.evaluated_at,
      validUntil: run.valid_until,
      stale: run.valid_until <= this.clock.now(),
      algorithmVersion: run.algorithm_version,
      configVersion: run.config_version,
      candidates: entries.filter((e) => e.eligible).map((e) => ({ rank: e.rank, recommended: e.rank === 1, donationId: e.donation_id, aidRequestId: e.aid_request_id, distanceKm: e.distance_km, allocationQty: e.allocation_qty, score: { u: e.u, k: e.k, l: e.l, p: e.p, sExact: e.s_exact, sStored: e.s_stored, snapshotId: e.snapshot_id } })),
      excluded: entries.filter((e) => !e.eligible).map((e) => ({ donationId: e.donation_id, aidRequestId: e.aid_request_id, failedFilters: e.failed_filters, distanceKm: e.distance_km })),
    };
  }

  // ------------------------------------------------------------------ Buat matching (T-MAT-01)
  async createMatch(
    actor: Actor,
    dto: { candidateRunId: string; donationId: string; aidRequestId: string; selectionReason?: string; donationVersion?: number; aidRequestVersion?: number; checklist: { itemCode: string; result: 'LOLOS' | 'GAGAL' | 'TIDAK_BERLAKU' }[] },
    requestId: string,
  ) {
    const cfg = await this.config.active(this.db);
    const now = this.clock.now();
    return this.database.transaction(async (tx) => {
      const run = await tx.selectFrom('candidate_runs').select(['id', 'valid_until', 'config_version_id']).where('id', '=', dto.candidateRunId).executeTakeFirst();
      if (!run) throw notFound('Hasil kandidat');
      if (run.valid_until <= now) throw new AppError('CANDIDATE_RUN_STALE');
      const entry = await tx.selectFrom('candidate_entries').selectAll().where('run_id', '=', run.id).where('donation_id', '=', dto.donationId).where('aid_request_id', '=', dto.aidRequestId).executeTakeFirst();
      if (!entry) throw notFound('Pasangan kandidat');
      if (!entry.eligible) throw new AppError('BUSINESS_RULE_VIOLATION', 'Pasangan tidak lolos filter E1–E8.', { failedFilters: entry.failed_filters });
      if (entry.rank !== 1 && !dto.selectionReason) throw new AppError('VALIDATION_ERROR', 'Alasan pemilihan wajib bila bukan rekomendasi peringkat 1.', [{ field: 'selectionReason', message: 'wajib' }]);
      // Urutan kunci baku: donations → aid_requests → matches.
      const d = await tx.selectFrom('donations').select(['id', 'status', 'version', 'donor_account_id', 'kind', 'best_before']).where('id', '=', dto.donationId).forUpdate().executeTakeFirstOrThrow();
      const r = await tx.selectFrom('aid_requests').select(['id', 'status', 'version', 'organization_id']).where('id', '=', dto.aidRequestId).forUpdate().executeTakeFirstOrThrow();
      await assertNoConflict(tx, actor.accountId, [{ type: 'HIBAH', id: d.id }, { type: 'DONATUR', id: d.donor_account_id }, { type: 'PENGAJUAN', id: r.id }, { type: 'ORGANISASI', id: r.organization_id }]);
      if (d.status === 'DALAM_PROSES' || r.status === 'DALAM_PROSES') throw new AppError('ACTIVE_MATCH_EXISTS');
      if (d.status !== 'TERVERIFIKASI' || r.status !== 'TERVERIFIKASI') throw new AppError('TRANSITION_NOT_ALLOWED', 'Hibah atau pengajuan tidak lagi TERVERIFIKASI. Muat ulang kandidat.', { donationStatus: d.status, aidRequestStatus: r.status });
      assertVersion(d.version, dto.donationVersion);
      assertVersion(r.version, dto.aidRequestVersion);
      // Daftar periksa CK-MAT (FR-111).
      const defs = await tx.selectFrom('checklist_definitions').select(['item_code', 'mandatory_rule']).where('checklist_code', '=', 'CK-MAT').where('active', '=', true).execute();
      const missing = defs
        .filter((x) => x.mandatory_rule === 'WAJIB' || (x.mandatory_rule === 'WAJIB_BILA_MAKANAN' && d.kind === 'MAKANAN') || (x.mandatory_rule === 'WAJIB_BILA_BUKAN_REKOMENDASI' && entry.rank !== 1))
        .filter((x) => dto.checklist.find((c) => c.itemCode === x.item_code)?.result !== 'LOLOS')
        .map((x) => x.item_code);
      const unknown = dto.checklist.filter((c) => !defs.some((x) => x.item_code === c.itemCode));
      if (unknown.length) throw new AppError('VALIDATION_ERROR', 'Butir bukan milik CK-MAT.', unknown.map((u) => ({ field: 'checklist', message: u.itemCode })));
      if (missing.length) throw new AppError('CHECKLIST_INCOMPLETE', undefined, { missing });
      const donor = await tx.selectFrom('donor_profiles').select(['is_anonymous', 'display_name']).where('account_id', '=', d.donor_account_id).executeTakeFirstOrThrow();
      const reasonRef = dto.selectionReason ? (await this.audit.writeChange(tx, 'MATCH', run.id, { freeText: { selectionReason: dto.selectionReason } })).id : null;
      let deadline = addMs(now, cfg.params.timeouts.TO01_matchResponseGoodsHours * HOUR);
      if (d.kind === 'MAKANAN') {
        const cap = addMs(now, cfg.params.timeouts.TO02_matchResponseFoodMaxHours * HOUR);
        deadline = d.best_before && d.best_before < cap ? d.best_before : cap;
      }
      const m = await tx
        .insertInto('matches')
        .values({ donation_id: d.id, aid_request_id: r.id, qty_allocated: entry.allocation_qty!, candidate_run_id: run.id, score_snapshot_id: entry.score_snapshot_id!, chosen_rank: entry.rank!, selection_reason_ref: reasonRef, response_deadline: deadline, donor_anonymous: donor.is_anonymous, donor_label: donor.is_anonymous ? 'Donatur Anonim' : (donor.display_name ?? 'Donatur'), created_by: actor.accountId })
        .returning(['id', 'status'])
        .executeTakeFirstOrThrow();
      for (const c of dto.checklist) {
        await tx.insertInto('checklist_results').values({ subject_type: 'MATCHING', subject_id: m.id, checklist_code: 'CK-MAT', item_code: c.itemCode, result: c.result, checked_by: actor.accountId }).execute();
      }
      await tx.updateTable('donations').set({ status: 'DALAM_PROSES', version: sql`version + 1` }).where('id', '=', d.id).execute();
      await tx.updateTable('aid_requests').set({ status: 'DALAM_PROSES', version: sql`version + 1` }).where('id', '=', r.id).execute();
      const who = auditActorOf(actor);
      await this.transitions.record(tx, { objectType: 'MATCH', objectId: m.id, from: null, to: 'DICOCOKKAN', code: 'T-MAT-01', action: 'MATCH_CREATED', actor: who, requestId, reasonCode: `RANK_${entry.rank}` });
      await this.transitions.record(tx, { objectType: 'DONATION', objectId: d.id, from: 'TERVERIFIKASI', to: 'DALAM_PROSES', code: 'T-ITM-05', action: 'ITEM_MATCHED', actor: who, requestId });
      await this.transitions.record(tx, { objectType: 'AID_REQUEST', objectId: r.id, from: 'TERVERIFIKASI', to: 'DALAM_PROSES', code: 'T-REQ-05', action: 'REQUEST_MATCHED', actor: who, requestId });
      await this.outbox.emit(tx, 'MATCH_CREATED', 'MATCH', m.id, [{ accountId: d.donor_account_id, title: 'Hibah Anda dicocokkan', body: 'Ada organisasi yang membutuhkan hibah Anda. Mohon setujui atau tolak sebelum tenggat.', linkType: 'MATCH', linkId: m.id, whatsapp: true }]);
      return { matchId: m.id, status: m.status, qtyAllocated: entry.allocation_qty, chosenRank: entry.rank, responseDeadline: deadline };
    });
  }

  async adminMatches(status: string) {
    const rows = await this.db
      .selectFrom('matches')
      .innerJoin('donations', 'donations.id', 'matches.donation_id')
      .innerJoin('catalog_items', 'catalog_items.id', 'donations.catalog_item_id')
      .innerJoin('aid_requests', 'aid_requests.id', 'matches.aid_request_id')
      .innerJoin('organizations', 'organizations.id', 'aid_requests.organization_id')
      .innerJoin('districts', 'districts.id', 'organizations.district_id')
      .select(['matches.id', 'matches.status', 'matches.qty_allocated', 'matches.response_deadline', 'matches.created_at', 'matches.donor_label', 'matches.donation_id', 'matches.aid_request_id', 'catalog_items.name as item_name', 'catalog_items.unit', 'organizations.name as org_name', 'districts.name as district'])
      .where('matches.status', '=', status as never)
      .orderBy('matches.created_at', 'desc')
      .limit(100)
      .execute();
    return rows.map((r) => ({
      matchId: r.id,
      status: r.status,
      item: { name: r.item_name, unit: r.unit },
      qtyAllocated: r.qty_allocated,
      organizationName: r.org_name,
      districtName: r.district,
      donorLabel: r.donor_label,
      donationId: r.donation_id,
      aidRequestId: r.aid_request_id,
      responseDeadline: r.response_deadline,
      createdAt: r.created_at,
    }));
  }

  async adminCancel(actor: Actor, matchId: string, reason: string, requestId: string) {
    return this.database.transaction(async (tx) => {
      const m = await tx.selectFrom('matches').select(['status']).where('id', '=', matchId).executeTakeFirst();
      if (!m) throw notFound('Matching');
      if (m.status !== 'DICOCOKKAN') throw new AppError('TRANSITION_NOT_ALLOWED', 'Hanya matching DICOCOKKAN yang dapat dibatalkan di sini; gunakan pembatalan pengiriman bila sudah disetujui.', { currentStatus: m.status, transition: 'T-MAT-06' });
      await this.audit.writeChange(tx, 'MATCH', matchId, { freeText: { reason } });
      const ok = await this.matchCancel.endPendingMatch(tx, matchId, 'DIBATALKAN', 'ADMIN', auditActorOf(actor), requestId);
      if (!ok) throw new AppError('ALREADY_DECIDED');
      return { matchId, status: 'DIBATALKAN' };
    });
  }

  // ------------------------------------------------------------------ Donatur (FR-035..037)
  private donorMatchView(m: { id: string; status: string; qty_allocated: number; response_deadline: Date; delivery_method: string | null; item_name: string; unit: string; donation_id: string; urgency: string; urgency_verified: string | null; reason_text: string; beneficiaries: number; category: string; district: string; distance_km: string | null; s_stored: string; shipment_id: string | null }) {
    return {
      matchId: m.id,
      status: m.status,
      donationId: m.donation_id,
      item: { name: m.item_name, unit: m.unit },
      qtyAllocated: m.qty_allocated,
      responseDeadline: m.response_deadline,
      deliveryMethod: m.delivery_method,
      recipient: { category: m.category, districtName: m.district, distanceKm: m.distance_km, beneficiaries: m.beneficiaries, urgencyLabel: URGENCY_LABEL[m.urgency_verified ?? m.urgency], reasonText: m.reason_text },
      sDisplay: roundHalfUp(m.s_stored, 0).toNumber(),
      shipmentId: m.shipment_id,
    };
  }

  private donorMatchQuery(db: Db | Tx) {
    return db
      .selectFrom('matches')
      .innerJoin('donations', 'donations.id', 'matches.donation_id')
      .innerJoin('catalog_items', 'catalog_items.id', 'donations.catalog_item_id')
      .innerJoin('aid_requests', 'aid_requests.id', 'matches.aid_request_id')
      .innerJoin('organizations', 'organizations.id', 'aid_requests.organization_id')
      .innerJoin('org_categories', 'org_categories.code', 'organizations.category_code')
      .innerJoin('districts', 'districts.id', 'organizations.district_id')
      .innerJoin('score_snapshots', 'score_snapshots.id', 'matches.score_snapshot_id')
      .leftJoin('candidate_entries', (j) => j.onRef('candidate_entries.run_id', '=', 'matches.candidate_run_id').onRef('candidate_entries.donation_id', '=', 'matches.donation_id').onRef('candidate_entries.aid_request_id', '=', 'matches.aid_request_id'))
      .leftJoin('shipments', 'shipments.match_id', 'matches.id')
      .select(['matches.id', 'matches.status', 'matches.qty_allocated', 'matches.response_deadline', 'matches.delivery_method', 'catalog_items.name as item_name', 'catalog_items.unit', 'matches.donation_id', 'aid_requests.urgency', 'aid_requests.urgency_verified', 'aid_requests.reason_text', 'aid_requests.beneficiaries', 'org_categories.label as category', 'districts.name as district', 'candidate_entries.distance_km', 'score_snapshots.s_stored', 'shipments.id as shipment_id', 'donations.donor_account_id']);
  }

  async donorMatches(actor: Actor) {
    const rows = await this.donorMatchQuery(this.db).where('donations.donor_account_id', '=', actor.accountId).orderBy('matches.created_at', 'desc').limit(50).execute();
    return rows.map((r) => this.donorMatchView(r));
  }

  async donorApprove(actor: Actor, matchId: string, dto: { deliveryMethod: 'METODE_1' | 'METODE_2'; acknowledgedAnonymityWarning?: boolean }, requestId: string) {
    const cfg = await this.config.active(this.db);
    const now = this.clock.now();
    return this.database.transaction(async (tx) => {
      const pre = await tx.selectFrom('matches').innerJoin('donations', 'donations.id', 'matches.donation_id').select(['matches.donation_id', 'matches.aid_request_id', 'donations.donor_account_id']).where('matches.id', '=', matchId).executeTakeFirst();
      if (!pre || pre.donor_account_id !== actor.accountId) throw notFound('Matching');
      const d = await tx.selectFrom('donations').select(['id', 'kind']).where('id', '=', pre.donation_id).forUpdate().executeTakeFirstOrThrow();
      const r = await tx.selectFrom('aid_requests').select(['id', 'organization_id']).where('id', '=', pre.aid_request_id).forUpdate().executeTakeFirstOrThrow();
      const m = await tx.selectFrom('matches').select(['id', 'status', 'response_deadline', 'donor_anonymous']).where('id', '=', matchId).forUpdate().executeTakeFirstOrThrow();
      if (m.status !== 'DICOCOKKAN') throw new AppError('ALREADY_DECIDED', undefined, { currentStatus: m.status });
      if (m.response_deadline <= now) throw new AppError('DEADLINE_PASSED');
      if (dto.deliveryMethod === 'METODE_1' && m.donor_anonymous && dto.acknowledgedAnonymityWarning !== true) {
        throw new AppError('VALIDATION_ERROR', 'Metode 1 membuka identitas pengirim kepada organisasi saat pengantaran. Konfirmasi peringatan anonimitas.', [{ field: 'acknowledgedAnonymityWarning', message: 'wajib true' }]);
      }
      await tx.updateTable('matches').set({ status: 'DISETUJUI_DONATUR', decided_at: now, delivery_method: dto.deliveryMethod, version: sql`version + 1` }).where('id', '=', m.id).execute();
      const shp = await tx.insertInto('shipments').values({ match_id: m.id, method: dto.deliveryMethod }).returning(['id', 'status']).executeTakeFirstOrThrow();
      const who = { accountId: actor.accountId, role: 'DONATUR' as const };
      await this.transitions.record(tx, { objectType: 'MATCH', objectId: m.id, from: 'DICOCOKKAN', to: 'DISETUJUI_DONATUR', code: 'T-MAT-02', action: 'MATCH_APPROVED', actor: who, requestId });
      await this.transitions.record(tx, { objectType: 'SHIPMENT', objectId: shp.id, from: null, to: 'MENUNGGU_RINCIAN', code: 'T-SHP-01', action: 'SHIPMENT_CREATED', actor: who, requestId, reasonCode: dto.deliveryMethod });
      const cps = await tx.selectFrom('cp_memberships').select(['account_id', 'role', 'id']).where('organization_id', '=', r.organization_id).where('status', '=', 'TERVERIFIKASI').execute();
      await this.outbox.emit(tx, 'MATCH_APPROVED', 'SHIPMENT', shp.id, cps.filter((c) => c.account_id).map((c) => ({ accountId: c.account_id!, title: 'Bantuan akan dikirim', body: `Donatur menyetujui pengiriman bantuan (${dto.deliveryMethod === 'METODE_1' ? 'dikirim Donatur' : 'diatur ASA KITA'}).`, linkType: 'SHIPMENT', linkId: shp.id, whatsapp: true })));
      const detailsHours = d.kind === 'MAKANAN' ? cfg.params.timeouts.TO05_detailsFoodHours : cfg.params.timeouts.TO05_detailsGoodsHours;
      let recipient: Record<string, unknown>;
      const org = await tx.selectFrom('organizations').innerJoin('org_categories', 'org_categories.code', 'organizations.category_code').innerJoin('districts', 'districts.id', 'organizations.district_id').select(['organizations.name', 'organizations.address_line', 'organizations.lat', 'organizations.lng', 'org_categories.label', 'districts.name as district']).where('organizations.id', '=', r.organization_id).executeTakeFirstOrThrow();
      if (dto.deliveryMethod === 'METODE_1') {
        // SKPL §9.3: Metode 1 membuka alamat & CP Utama organisasi kepada Donatur (dicatat DATA_DISCLOSED).
        const primary = await tx.selectFrom('cp_memberships').innerJoin('accounts', 'accounts.id', 'cp_memberships.account_id').select(['accounts.name', 'accounts.phone_enc']).where('cp_memberships.organization_id', '=', r.organization_id).where('cp_memberships.role', '=', 'PRIMARY').where('cp_memberships.status', '=', 'TERVERIFIKASI').executeTakeFirst();
        recipient = { organizationName: org.name, deliveryAddress: org.address_line, lat: org.lat, lng: org.lng, primaryCp: primary ? { name: primary.name, whatsapp: this.crypto.decrypt(primary.phone_enc) } : null };
        await this.audit.record(tx, { actor: who, action: 'DATA_DISCLOSED', objectType: 'ORGANIZATION', objectId: r.organization_id, reasonCode: 'METODE_1_TO_DONOR', requestId });
      } else {
        recipient = { category: org.label, districtName: org.district };
      }
      return { matchId: m.id, status: 'DISETUJUI_DONATUR', deliveryMethod: dto.deliveryMethod, shipment: { id: shp.id, status: shp.status, detailsDeadline: addMs(now, detailsHours * HOUR) }, recipient };
    });
  }

  async donorReject(actor: Actor, matchId: string, reasonCode: DonorRejectReason, reasonText: string | undefined, requestId: string) {
    if (reasonCode === 'LAINNYA' && !reasonText) throw new AppError('VALIDATION_ERROR', undefined, [{ field: 'reasonText', message: 'wajib bila LAINNYA' }]);
    const cfg = await this.config.active(this.db);
    return this.database.transaction(async (tx) => {
      const pre = await tx.selectFrom('matches').innerJoin('donations', 'donations.id', 'matches.donation_id').select(['donations.donor_account_id', 'matches.status']).where('matches.id', '=', matchId).executeTakeFirst();
      if (!pre || pre.donor_account_id !== actor.accountId) throw notFound('Matching');
      if (reasonText) await this.audit.writeChange(tx, 'MATCH', matchId, { freeText: { rejectReason: reasonText }, subjectAccountIds: [actor.accountId] });
      const ok = await this.matchCancel.endPendingMatch(tx, matchId, 'DITOLAK_DONATUR', reasonCode, { accountId: actor.accountId, role: 'DONATUR' }, requestId, { donorRejectReason: reasonCode });
      if (!ok) throw new AppError('ALREADY_DECIDED', undefined, { currentStatus: pre.status });
      // Evaluasi bias (FR-123): penolakan berulang dalam jendela → tanda BIAS untuk ditinjau Admin.
      const since = new Date(this.clock.now().getTime() - cfg.params.rejectCooldownDays * DAY);
      const n = await tx.selectFrom('matches').innerJoin('donations', 'donations.id', 'matches.donation_id').select(sql<number>`count(*)::int`.as('n')).where('donations.donor_account_id', '=', actor.accountId).where('matches.status', '=', 'DITOLAK_DONATUR').where('matches.decided_at', '>=', since).executeTakeFirstOrThrow();
      let biasFlagged = false;
      if (n.n >= cfg.params.biasRejectThreshold) {
        const ins = await tx.insertInto('flags').values({ subject_type: 'DONATUR', subject_id: actor.accountId, kind: 'BIAS', reason_code: `TOLAK_${n.n}X_${cfg.params.rejectCooldownDays}H` }).onConflict((oc) => oc.doNothing()).returning('id').executeTakeFirst();
        biasFlagged = !!ins;
      }
      return { matchId, status: 'DITOLAK_DONATUR', biasFlagged };
    });
  }

  // ------------------------------------------------------------------ Reproduksibilitas (FR-121, NFR-029)
  async replay(snapshotId: string) {
    const s = await this.db.selectFrom('score_snapshots').selectAll().where('id', '=', snapshotId).executeTakeFirst();
    if (!s) throw notFound('Snapshot skor');
    const cfg = await this.config.byId(this.db, s.config_version_id);
    const recomputed = computeScore(s.inputs as never, cfg.params, s.evaluated_at);
    const stored = { u: s.u, k: s.k, l: s.l, p: s.p, sExact: s.s_exact, sStored: s.s_stored };
    const identical = recomputed.u === s.u && recomputed.k === s.k && recomputed.l === s.l && recomputed.p === s.p && recomputed.sExact === Number(s.s_exact).toFixed(4) && recomputed.sStored === Number(s.s_stored).toFixed(1);
    return { scoreSnapshotId: s.id, algorithmVersion: s.algorithm_version, configVersion: cfg.version, evaluatedAt: s.evaluated_at, identical, stored, recomputed };
  }

  // ------------------------------------------------------------------ Konfigurasi berversi (FR-060, TD-27)
  async listConfigs() {
    const rows = await this.db.selectFrom('config_versions').select(['id', 'version', 'params', 'assumptions', 'reason_text', 'created_by', 'activated_by', 'created_at', 'activated_at', 'is_active']).orderBy('version', 'desc').execute();
    return rows.map((r) => ({ id: r.id, version: r.version, params: r.params, assumptions: r.assumptions, reason: r.reason_text, createdAt: r.created_at, activatedAt: r.activated_at, isActive: r.is_active, createdByMe: undefined }));
  }

  async createConfig(actor: Actor, dto: { params: Partial<BusinessParams>; reason: string }, requestId: string) {
    const active: ActiveConfig = await this.config.active(this.db);
    const params = { ...active.params, ...dto.params, timeouts: { ...active.params.timeouts, ...(dto.params.timeouts ?? {}) }, retention: { ...active.params.retention, ...(dto.params.retention ?? {}) } } as BusinessParams;
    try {
      assertWeights(params.weights);
    } catch (e) {
      throw new AppError('BUSINESS_RULE_VIOLATION', (e as Error).message);
    }
    for (const [k, v] of Object.entries(params.radiusKm)) if (!(Number(v) > 0)) throw new AppError('VALIDATION_ERROR', `radiusKm.${k} harus > 0`);
    return this.database.transaction(async (tx) => {
      const next = await tx.selectFrom('config_versions').select(sql<number>`coalesce(max(version),0)+1`.as('v')).executeTakeFirstOrThrow();
      const row = await tx.insertInto('config_versions').values({ version: next.v, params: JSON.stringify(params), assumptions: JSON.stringify(active.assumptions), reason_text: dto.reason, created_by: actor.accountId }).returning(['id', 'version']).executeTakeFirstOrThrow();
      await this.audit.record(tx, { actor: auditActorOf(actor), action: 'CONFIG_CHANGED', objectType: 'CONFIG_VERSION', objectId: row.id, reasonCode: 'DIBUAT', requestId, change: { fieldChanges: [{ field: 'params', old: active.params, new: params }], freeText: { reason: dto.reason } } });
      return { id: row.id, version: row.version, isActive: false, params };
    });
  }

  async activateConfig(actor: Actor, id: string, requestId: string) {
    return this.database.transaction(async (tx) => {
      const c = await tx.selectFrom('config_versions').select(['id', 'version', 'created_by', 'is_active']).where('id', '=', id).forUpdate().executeTakeFirst();
      if (!c) throw notFound('Versi konfigurasi');
      if (c.is_active) throw new AppError('ALREADY_DECIDED', 'Versi ini sudah aktif.');
      if (c.created_by === actor.accountId) throw new AppError('FORBIDDEN', 'Versi konfigurasi harus diaktifkan oleh Admin yang berbeda dari pembuatnya (TD-27).');
      await tx.updateTable('config_versions').set({ is_active: false }).where('is_active', '=', true).execute();
      await tx.updateTable('config_versions').set({ is_active: true, activated_by: actor.accountId, activated_at: this.clock.now() }).where('id', '=', id).execute();
      await this.audit.record(tx, { actor: auditActorOf(actor), action: 'CONFIG_CHANGED', objectType: 'CONFIG_VERSION', objectId: id, reasonCode: 'DIAKTIFKAN', requestId });
      return { id, version: c.version, isActive: true };
    });
  }
}
