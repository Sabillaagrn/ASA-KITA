import { Controller, Get, Header, Injectable, Module, Query } from '@nestjs/common';
import { ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, Length, Matches } from 'class-validator';
import { sql } from 'kysely';
import { ApiDoc } from '../../common/decorators/api-doc.decorator';
import { Auth, Public } from '../../common/decorators/auth.decorator';
import { AppError, notFound } from '../../common/errors/app-error';
import { DatabaseService, Db } from '../../database/database.service';
import { Clock, HOUR } from '../../infrastructure/clock/clock';
import { BusinessConfigService } from '../platform/business-config.service';

export type Cell = number | '<5';
const FOOD_NEAR_EXPIRY_HOURS = 6;

export class MetricsQuery {
  @ApiPropertyOptional({ example: '2026-12', description: 'Bulan (UTC) untuk rasio tepat sasaran & median waktu ke matching; default bulan berjalan' })
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
  month?: string;
}

export class SearchQuery {
  @ApiPropertyOptional({ description: 'ID tepat (UUID) pengajuan/hibah/organisasi/matching/pengiriman/banding/laporan → satu objek' }) @IsOptional() @IsUUID() id?: string;
  @ApiPropertyOptional({ description: 'Kode pendek yang tampil di aplikasi (#PENG-B0F5, akhiran ID), UUID, atau potongan nama organisasi → daftar ≤ 20', example: '#PENG-B0F5' })
  @IsOptional() @IsString() @Length(3, 80) q?: string;
}

/** Dasbor publik (FR-055, §10.5), KPI Admin (FR-030), pencarian ID (FR-077). */
@Injectable()
export class ReportingService {
  private readonly cache = new Map<string, { at: number; value: unknown }>();

  constructor(
    private readonly database: DatabaseService,
    private readonly clock: Clock,
    private readonly config: BusinessConfigService,
  ) {}

  private get db(): Db {
    return this.database.db;
  }

  /** Sel dengan < minCell transaksi disembunyikan (FR-055). */
  static cell(n: number, minCell: number): Cell {
    return n < minCell ? '<5' : n;
  }

  async publicMetrics(month?: string) {
    const now = this.clock.now();
    const m = month ?? now.toISOString().slice(0, 7);
    const key = `metrics:${m}`;
    const hit = this.cache.get(key);
    if (hit && now.getTime() - hit.at < HOUR) return hit.value;
    const minCell = (await this.config.active(this.db)).params.publicMetricsMinCell;
    const start = new Date(`${m}-01T00:00:00.000Z`);
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
    const done = this.db
      .selectFrom('shipments')
      .innerJoin('matches', 'matches.id', 'shipments.match_id')
      .innerJoin('aid_requests', 'aid_requests.id', 'matches.aid_request_id')
      .innerJoin('catalog_items', 'catalog_items.id', 'aid_requests.catalog_item_id')
      .innerJoin('organizations', 'organizations.id', 'aid_requests.organization_id')
      .innerJoin('districts', 'districts.id', 'organizations.district_id')
      .where('shipments.status', '=', 'SELESAI');
    const total = await done.select(sql<number>`count(*)::int`.as('n')).executeTakeFirstOrThrow();
    const byCategory = await done.select(['catalog_items.category', sql<number>`count(*)::int`.as('n')]).groupBy('catalog_items.category').orderBy('catalog_items.category').execute();
    const byDistrict = await done.select(['districts.id', 'districts.name', sql<number>`count(*)::int`.as('n')]).groupBy(['districts.id', 'districts.name']).orderBy('districts.name').execute();
    const monthDone = await this.db
      .selectFrom('shipments')
      .innerJoin('matches', 'matches.id', 'shipments.match_id')
      .leftJoin('receipt_confirmations', 'receipt_confirmations.shipment_id', 'shipments.id')
      .select([
        sql<number>`count(*)::int`.as('n'),
        sql<number>`count(*) filter (where shipments.qty_received = matches.qty_allocated and coalesce(receipt_confirmations.fit_ok, false))::int`.as('on_target'),
      ])
      .where('shipments.status', '=', 'SELESAI')
      .where('shipments.completed_at', '>=', start)
      .where('shipments.completed_at', '<', end)
      .executeTakeFirstOrThrow();
    const ttm = await this.db
      .selectFrom('status_transitions')
      .innerJoin('matches', 'matches.id', 'status_transitions.object_id')
      .innerJoin('aid_requests', 'aid_requests.id', 'matches.aid_request_id')
      .select([sql<number>`count(*)::int`.as('n'), sql<string | null>`percentile_cont(0.5) within group (order by extract(epoch from (status_transitions.at - aid_requests.first_verified_at)) / 3600.0)`.as('median_h')])
      .where('status_transitions.object_type', '=', 'MATCH')
      .where('status_transitions.transition_code', '=', 'T-MAT-02')
      .where('status_transitions.at', '>=', start)
      .where('status_transitions.at', '<', end)
      .where('aid_requests.first_verified_at', 'is not', null)
      .executeTakeFirstOrThrow();
    const value = {
      generatedAt: now,
      minCell,
      completedShipments: ReportingService.cell(total.n, minCell),
      byCategory: byCategory.map((r) => ({ category: r.category, completed: ReportingService.cell(r.n, minCell) })),
      byDistrict: byDistrict.map((r) => ({ districtId: r.id, districtName: r.name, completed: ReportingService.cell(r.n, minCell) })),
      month: {
        month: m,
        completed: ReportingService.cell(monthDone.n, minCell),
        onTargetRatio: monthDone.n < minCell ? '<5' : (monthDone.on_target / monthDone.n).toFixed(3),
        medianHoursToMatch: ttm.n < minCell || ttm.median_h === null ? '<5' : Number(ttm.median_h).toFixed(1),
      },
      organizationNames: 'not-implemented: nama organisasi hanya bila organisasi setuju (persetujuan belum dimodelkan)',
    };
    this.cache.set(key, { at: now.getTime(), value });
    return value;
  }

  async kpis() {
    const cfg = await this.config.active(this.db);
    const now = this.clock.now();
    const vSla = new Date(now.getTime() - cfg.params.timeouts.TO07_verificationSlaHours * HOUR);
    const aSla = new Date(now.getTime() - cfg.params.timeouts.TO08_appealSlaHours * HOUR);
    const cnt = sql<number>`count(*)::int`;
    const late = (col: string, before: Date) => sql<number>`count(*) filter (where ${sql.ref(col)} < ${before})::int`;
    const [don, org, cp, req, itm, apl, rpt] = await Promise.all([
      this.db.selectFrom('donor_profiles').select([cnt.as('n'), late('updated_at', vSla).as('late')]).where('verification_status', '=', 'MENUNGGU_VERIFIKASI').executeTakeFirstOrThrow(),
      this.db.selectFrom('organizations').select([cnt.as('n'), late('updated_at', vSla).as('late')]).where('status', '=', 'MENUNGGU_VERIFIKASI').executeTakeFirstOrThrow(),
      this.db.selectFrom('cp_memberships').select([cnt.as('n'), late('updated_at', vSla).as('late')]).where('status', '=', 'MENUNGGU_VERIFIKASI').executeTakeFirstOrThrow(),
      this.db.selectFrom('aid_requests').select([cnt.as('n'), late('updated_at', vSla).as('late')]).where('status', '=', 'DIAJUKAN').executeTakeFirstOrThrow(),
      this.db.selectFrom('donations').select([cnt.as('n'), late('updated_at', vSla).as('late')]).where('status', '=', 'DIAJUKAN').executeTakeFirstOrThrow(),
      this.db.selectFrom('appeals').select([cnt.as('n'), late('created_at', aSla).as('late')]).where('status', 'in', ['DIAJUKAN', 'DITINJAU']).where('sla_paused', '=', false).executeTakeFirstOrThrow(),
      this.db.selectFrom('reports').select([cnt.as('n'), late('created_at', vSla).as('late')]).where('status', '=', 'TERBUKA').executeTakeFirstOrThrow(),
    ]);
    const food = await this.db.selectFrom('donations').select(cnt.as('n')).where('kind', '=', 'MAKANAN').where('status', 'in', ['TERVERIFIKASI', 'DALAM_PROSES']).where('best_before', '<', new Date(now.getTime() + FOOD_NEAR_EXPIRY_HOURS * HOUR)).executeTakeFirstOrThrow();
    const bias = await this.db.selectFrom('flags').select(cnt.as('n')).where('kind', '=', 'BIAS').where('cleared_at', 'is', null).executeTakeFirstOrThrow();
    const since = new Date(now.getTime() - 30 * 24 * HOUR);
    const med = await sql<{ median_h: string | null; n: number }>`
      select percentile_cont(0.5) within group (order by h) as median_h, count(*)::int as n from (
        select extract(epoch from (first_verified_at - created_at)) / 3600.0 as h from aid_requests where first_verified_at >= ${since}
        union all
        select extract(epoch from (verified_at - created_at)) / 3600.0 from donations where verified_at >= ${since}
      ) t`.execute(this.db);
    const q = (r: { n: number; late: number }) => ({ waiting: r.n, slaBreached: r.late });
    return {
      generatedAt: now,
      queues: { DONATUR: q(don), ORGANISASI: q(org), CP: q(cp), PENGAJUAN: q(req), HIBAH: q(itm), BANDING: q(apl), LAPORAN: q(rpt) },
      slaHours: { verification: cfg.params.timeouts.TO07_verificationSlaHours, appeal: cfg.params.timeouts.TO08_appealSlaHours },
      foodNearExpiry: { count: food.n, withinHours: FOOD_NEAR_EXPIRY_HOURS },
      activeBiasFlags: bias.n,
      medianVerificationHours30d: { value: med.rows[0].median_h === null ? null : Number(med.rows[0].median_h).toFixed(1), sample: med.rows[0].n, basis: 'pengajuan & hibah: waktu verifikasi pertama − waktu dibuat' },
    };
  }

  /** Cari objek admin dari UUID, kode pendek (#PENG-B0F5 → akhiran "b0f5"), atau nama organisasi. */
  async lookup(raw: string) {
    const PREFIX: Record<string, string> = { PENG: 'PENGAJUAN', HIB: 'HIBAH', ORG: 'ORGANISASI', MTCH: 'MATCHING', BND: 'BANDING', CP: 'CP', DON: 'DONATUR', AKN: 'DONATUR', KRM: 'PENGIRIMAN', SHP: 'PENGIRIMAN' };
    const q = raw.trim().replace(/^#/, '');
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(q) ? q.toLowerCase() : null;
    const m = /^([A-Za-z]+)-([0-9a-fA-F]{4,32})$/.exec(q);
    const only = m ? PREFIX[m[1].toUpperCase()] : undefined;
    const hex = uuid ? null : m ? m[2].toLowerCase() : /^[0-9a-f]{4,32}$/i.test(q) ? q.toLowerCase() : null;
    if (!uuid && !hex && q.length < 3) return [];
    const idMatch = (col: string) => (uuid ? sql<boolean>`${sql.ref(col)} = ${uuid}::uuid` : hex ? sql<boolean>`${sql.ref(col)}::text like ${'%' + hex}` : sql<boolean>`false`);
    const want = (t: string) => !only || only === t;
    type Hit = { type: string; id: string; label: string; status: string; createdAt: Date };
    const hits: Hit[] = [];
    const L = 20;
    if (want('PENGAJUAN') && (uuid || hex)) {
      const r = await this.db.selectFrom('aid_requests').innerJoin('organizations', 'organizations.id', 'aid_requests.organization_id').innerJoin('catalog_items', 'catalog_items.id', 'aid_requests.catalog_item_id').select(['aid_requests.id', 'aid_requests.status', 'aid_requests.created_at', 'catalog_items.name as item', 'organizations.name as org']).where(idMatch('aid_requests.id')).limit(L).execute();
      hits.push(...r.map((x) => ({ type: 'PENGAJUAN', id: x.id, label: `${x.item} · ${x.org}`, status: x.status, createdAt: x.created_at })));
    }
    if (want('HIBAH') && (uuid || hex)) {
      const r = await this.db.selectFrom('donations').innerJoin('catalog_items', 'catalog_items.id', 'donations.catalog_item_id').select(['donations.id', 'donations.status', 'donations.created_at', 'donations.qty_total', 'catalog_items.name as item', 'catalog_items.unit']).where(idMatch('donations.id')).limit(L).execute();
      hits.push(...r.map((x) => ({ type: 'HIBAH', id: x.id, label: `${x.item} · ${x.qty_total} ${x.unit}`, status: x.status, createdAt: x.created_at })));
    }
    if (want('ORGANISASI')) {
      let oq = this.db.selectFrom('organizations').select(['id', 'name', 'status', 'created_at']);
      oq = uuid || hex ? oq.where(idMatch('organizations.id')) : oq.where('name', 'ilike', `%${q.replace(/[%_\\]/g, '')}%`);
      const r = await oq.limit(L).execute();
      hits.push(...r.map((x) => ({ type: 'ORGANISASI', id: x.id, label: x.name, status: x.status, createdAt: x.created_at })));
    }
    if (want('MATCHING') && (uuid || hex)) {
      const r = await this.db.selectFrom('matches').innerJoin('donations', 'donations.id', 'matches.donation_id').innerJoin('catalog_items', 'catalog_items.id', 'donations.catalog_item_id').select(['matches.id', 'matches.status', 'matches.created_at', 'matches.qty_allocated', 'catalog_items.name as item']).where(idMatch('matches.id')).limit(L).execute();
      hits.push(...r.map((x) => ({ type: 'MATCHING', id: x.id, label: `${x.item} · ${x.qty_allocated}`, status: x.status, createdAt: x.created_at })));
    }
    if (want('PENGIRIMAN') && (uuid || hex)) {
      const r = await this.db.selectFrom('shipments').innerJoin('matches', 'matches.id', 'shipments.match_id').innerJoin('donations', 'donations.id', 'matches.donation_id').innerJoin('catalog_items', 'catalog_items.id', 'donations.catalog_item_id').select(['shipments.id', 'shipments.status', 'shipments.created_at', 'catalog_items.name as item']).where(idMatch('shipments.id')).limit(L).execute();
      hits.push(...r.map((x) => ({ type: 'PENGIRIMAN', id: x.id, label: x.item, status: x.status, createdAt: x.created_at })));
    }
    if (want('BANDING') && (uuid || hex)) {
      const r = await this.db.selectFrom('appeals').select(['id', 'status', 'type', 'created_at']).where(idMatch('appeals.id')).limit(L).execute();
      hits.push(...r.map((x) => ({ type: 'BANDING', id: x.id, label: String(x.type), status: x.status, createdAt: x.created_at })));
    }
    if (want('CP') && (uuid || hex)) {
      const r = await this.db.selectFrom('cp_memberships').innerJoin('organizations', 'organizations.id', 'cp_memberships.organization_id').leftJoin('accounts', 'accounts.id', 'cp_memberships.account_id').select(['cp_memberships.id', 'cp_memberships.status', 'cp_memberships.created_at', 'accounts.name', 'organizations.name as org']).where(idMatch('cp_memberships.id')).limit(L).execute();
      hits.push(...r.map((x) => ({ type: 'CP', id: x.id, label: `${x.name ?? 'Undangan'} · ${x.org}`, status: x.status, createdAt: x.created_at })));
    }
    if (want('DONATUR') && (uuid || hex)) {
      const r = await this.db.selectFrom('donor_profiles').innerJoin('accounts', 'accounts.id', 'donor_profiles.account_id').select(['donor_profiles.account_id as id', 'donor_profiles.verification_status as status', 'accounts.created_at', 'accounts.name']).where(idMatch('donor_profiles.account_id')).limit(L).execute();
      hits.push(...r.map((x) => ({ type: 'DONATUR', id: x.id, label: x.name, status: x.status, createdAt: x.created_at })));
    }
    return hits.sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)).slice(0, L);
  }

  async search(id: string) {
    const probes: [string, () => Promise<{ id: string; status: string } | undefined>][] = [
      ['PENGAJUAN', () => this.db.selectFrom('aid_requests').select(['id', 'status']).where('id', '=', id).executeTakeFirst()],
      ['HIBAH', () => this.db.selectFrom('donations').select(['id', 'status']).where('id', '=', id).executeTakeFirst()],
      ['ORGANISASI', () => this.db.selectFrom('organizations').select(['id', 'status']).where('id', '=', id).executeTakeFirst()],
      ['MATCHING', () => this.db.selectFrom('matches').select(['id', 'status']).where('id', '=', id).executeTakeFirst()],
      ['PENGIRIMAN', () => this.db.selectFrom('shipments').select(['id', 'status']).where('id', '=', id).executeTakeFirst()],
      ['BANDING', () => this.db.selectFrom('appeals').select(['id', 'status']).where('id', '=', id).executeTakeFirst()],
      ['LAPORAN', () => this.db.selectFrom('reports').select(['id', 'status']).where('id', '=', id).executeTakeFirst()],
    ];
    for (const [type, probe] of probes) {
      const r = await probe();
      if (r) return { type, id: r.id, status: r.status };
    }
    throw notFound('Objek dengan ID tersebut');
  }
}

@ApiTags('14 Dasbor & KPI')
@Controller()
export class ReportingController {
  constructor(private readonly svc: ReportingService) {}

  @Get('public/metrics')
  @Public()
  @Header('Cache-Control', 'public, max-age=3600')
  @ApiDoc({
    summary: 'Dasbor publik: penyaluran SELESAI, per kategori, per kecamatan, rasio tepat sasaran, median waktu ke matching',
    description: 'Rumus §10.5. Sel dengan < 5 transaksi tampil `"<5"` (juga rasio & median bila basisnya < 5). Di-cache 1 jam per bulan. Nama organisasi TIDAK ditampilkan (persetujuan organisasi belum dimodelkan).',
    access: 'publik', implStatus: 'partial', requirements: ['FR-055', 'RD-19'],
    example: { generatedAt: '2026-12-14T08:00:00.000Z', minCell: 5, completedShipments: 12, byCategory: [{ category: 'Perlengkapan tidur', completed: 7 }, { category: 'Makanan siap saji', completed: '<5' }], byDistrict: [{ districtId: 'DEV-CIBIRU', districtName: 'Cibiru', completed: '<5' }], month: { month: '2026-12', completed: 6, onTargetRatio: '0.833', medianHoursToMatch: '20.5' }, organizationNames: 'not-implemented' },
  })
  metrics(@Query() q: MetricsQuery) {
    return this.svc.publicMetrics(q.month);
  }

  @Get('admin/kpis')
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'KPI Admin: antrean per jenis, melewati SLA, makanan mendekati batas, tanda bias, median waktu verifikasi', access: 'admin', requirements: ['FR-030'], example: { generatedAt: '2026-12-14T08:00:00.000Z', queues: { DONATUR: { waiting: 3, slaBreached: 1 }, ORGANISASI: { waiting: 2, slaBreached: 0 } }, foodNearExpiry: { count: 1, withinHours: 6 }, activeBiasFlags: 0, medianVerificationHours30d: { value: '5.2', sample: 14 } } })
  kpis() {
    return this.svc.kpis();
  }

  @Get('admin/search')
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Pencarian ID (tepat via `id`, atau kode pendek/nama organisasi via `q`)', description: '`id` = UUID tepat → satu objek `{type,id,status}` (404 bila tidak ada). `q` = kode pendek yang tampil di aplikasi (#PENG-xxxx, #HIB-, #ORG-, #MTCH-, #BND-, #CP-, #DON-; pencocokan akhiran ID), UUID, atau potongan nama organisasi → daftar ≤ 20 `{type,id,label,status,createdAt}`. Nama orang (Donatur/CP) tidak dicari.', access: 'admin', requirements: ['FR-077'], example: { type: 'PENGAJUAN', id: '0193b7c2-0000-7000-8000-0000000000a1', status: 'TERVERIFIKASI' }, errors: ['NOT_FOUND', 'VALIDATION_ERROR'] })
  search(@Query() q: SearchQuery) {
    if (q.id) return this.svc.search(q.id);
    if (q.q) return this.svc.lookup(q.q);
    throw new AppError('VALIDATION_ERROR');
  }
}

@Module({ controllers: [ReportingController], providers: [ReportingService] })
export class ReportingModule {}
