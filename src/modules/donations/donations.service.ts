import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { AppError, notFound } from '../../common/errors/app-error';
import { decodeCursor, toPage } from '../../common/pagination/pagination';
import type { Actor } from '../../common/request-context';
import { assertVersion } from '../../common/utils/guards';
import { ENV, Env } from '../../config/env';
import { DatabaseService, Db, Tx } from '../../database/database.service';
import { Clock, HOUR } from '../../infrastructure/clock/clock';
import { CryptoService } from '../../infrastructure/crypto/crypto.service';
import type { AuditActorRef } from '../audit/audit.service';
import { MatchCancellationService } from '../domain/match-cancellation.service';
import { FilesService } from '../files/files.service';
import { BusinessConfigService } from '../platform/business-config.service';
import { TransitionsService } from '../platform/transitions.service';
import type { CreateDonationDto, UpdateDonationDto } from './donations.dto';

const DONOR: (a: Actor) => AuditActorRef = (a) => ({ accountId: a.accountId, role: 'DONATUR' });
/** Field inti (PD-07/TD-26): perubahan saat TERVERIFIKASI → kembali DIAJUKAN untuk verifikasi ulang. */
const CORE_FIELDS = ['catalog_item_id', 'qty_total', 'condition', 'is_halal', 'is_sealed', 'best_before', 'pickup_lat', 'pickup_lng', 'pickup_district_id'] as const;

@Injectable()
export class DonationsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly transitions: TransitionsService,
    private readonly files: FilesService,
    private readonly config: BusinessConfigService,
    private readonly matchCancel: MatchCancellationService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private get db(): Db {
    return this.database.db;
  }

  private async validate(db: Db | Tx, dto: CreateDonationDto) {
    const item = await db.selectFrom('catalog_items').select(['kind', 'active']).where('id', '=', dto.catalogItemId).executeTakeFirst();
    if (!item?.active) throw new AppError('VALIDATION_ERROR', 'Item katalog tidak ditemukan atau tidak aktif.', [{ field: 'catalogItemId', message: 'tidak aktif' }]);
    const district = await db.selectFrom('districts').select('id').where('id', '=', dto.pickup.districtId).executeTakeFirst();
    if (!district) throw new AppError('VALIDATION_ERROR', undefined, [{ field: 'pickup.districtId', message: 'kecamatan tidak dikenal' }]);
    const [minLat, minLng, maxLat, maxLng] = this.env.PILOT_BBOX.split(',').map(Number);
    if (dto.pickup.lat < minLat || dto.pickup.lat > maxLat || dto.pickup.lng < minLng || dto.pickup.lng > maxLng) throw new AppError('VALIDATION_ERROR', 'Lokasi penjemputan di luar wilayah uji coba.', [{ field: 'pickup', message: 'di luar wilayah uji coba' }]);
    const from = new Date(dto.readyFrom);
    const until = new Date(dto.readyUntil);
    if (until <= from) throw new AppError('VALIDATION_ERROR', undefined, [{ field: 'readyUntil', message: 'harus setelah readyFrom' }]);
    if (item.kind === 'MAKANAN') {
      const cfg = await this.config.active(db);
      const minBest = this.clock.now().getTime() + cfg.params.foodMinHoursAtRegistration * HOUR;
      const errs = [];
      if (!dto.bestBefore || new Date(dto.bestBefore).getTime() < minBest) errs.push({ field: 'bestBefore', message: `wajib dan ≥ sekarang + ${cfg.params.foodMinHoursAtRegistration} jam` });
      if (dto.isHalal !== true) errs.push({ field: 'isHalal', message: 'makanan wajib halal' });
      if (dto.isSealed !== true) errs.push({ field: 'isSealed', message: 'makanan wajib tersegel' });
      if (errs.length) throw new AppError('VALIDATION_ERROR', 'Syarat makanan tidak terpenuhi.', errs);
    } else if (!dto.condition) {
      throw new AppError('VALIDATION_ERROR', undefined, [{ field: 'condition', message: 'wajib untuk barang' }]);
    }
    return item.kind;
  }

  private values(dto: CreateDonationDto, kind: 'BARANG' | 'MAKANAN') {
    return {
      catalog_item_id: dto.catalogItemId,
      kind,
      description: dto.description ?? null,
      qty_total: dto.qtyTotal,
      condition: kind === 'BARANG' ? dto.condition! : null,
      is_halal: kind === 'MAKANAN' ? true : null,
      is_sealed: kind === 'MAKANAN' ? true : null,
      best_before: kind === 'MAKANAN' ? new Date(dto.bestBefore!) : null,
      pickup_lat: dto.pickup.lat.toFixed(6),
      pickup_lng: dto.pickup.lng.toFixed(6),
      pickup_district_id: dto.pickup.districtId,
      pickup_address_enc: this.crypto.encrypt(dto.pickup.address.trim()),
      ready_from: new Date(dto.readyFrom),
      ready_until: new Date(dto.readyUntil),
      preferred_method: dto.preferredMethod,
    };
  }

  private async attachPhotos(tx: Tx, actor: Actor, donationId: string, ids: string[]) {
    const existing = await tx.selectFrom('donation_photos').select('file_id').where('donation_id', '=', donationId).execute();
    await this.files.assertAttachable(tx, actor.accountId, ids.filter((f) => !existing.some((x) => x.file_id === f)), 'FOTO_HIBAH');
    await tx.deleteFrom('donation_photos').where('donation_id', '=', donationId).where('file_id', 'not in', ids).execute();
    for (const f of ids) {
      await tx.insertInto('donation_photos').values({ donation_id: donationId, file_id: f }).onConflict((oc) => oc.doNothing()).execute();
      await tx.updateTable('files').set({ subject_type: 'HIBAH', subject_id: donationId }).where('id', '=', f).execute();
    }
  }

  async create(actor: Actor, dto: CreateDonationDto, requestId: string) {
    const kind = await this.validate(this.db, dto);
    return this.database.transaction(async (tx) => {
      const row = await tx
        .insertInto('donations')
        .values({ donor_account_id: actor.accountId, eligibility_declared_at: this.clock.now(), ...this.values(dto, kind) })
        .returning(['id', 'status', 'version'])
        .executeTakeFirstOrThrow();
      await this.attachPhotos(tx, actor, row.id, dto.photoFileIds);
      await this.transitions.record(tx, { objectType: 'DONATION', objectId: row.id, from: null, to: 'DIAJUKAN', code: 'T-ITM-01', action: 'ITEM_SUBMITTED', actor: DONOR(actor), requestId });
      return { id: row.id, status: row.status, version: row.version };
    });
  }

  async listMine(actor: Actor, q: { cursor?: string; limit?: number; status?: string }) {
    const limit = q.limit ?? 20;
    const c = decodeCursor(q.cursor);
    let query = this.db
      .selectFrom('donations')
      .innerJoin('catalog_items', 'catalog_items.id', 'donations.catalog_item_id')
      .select(['donations.id', 'donations.kind', 'donations.status', 'donations.qty_total', 'donations.qty_distributed', 'donations.best_before', 'donations.preferred_method', 'donations.created_at', 'donations.version', 'catalog_items.name as item_name', 'catalog_items.unit'])
      .where('donations.donor_account_id', '=', actor.accountId);
    if (q.status) query = query.where('donations.status', '=', q.status as never);
    if (c) query = query.where((eb) => eb.or([eb('donations.created_at', '<', new Date(c.t)), eb.and([eb('donations.created_at', '=', new Date(c.t)), eb('donations.id', '<', c.id)])]));
    const rows = await query.orderBy('donations.created_at', 'desc').orderBy('donations.id', 'desc').limit(limit + 1).execute();
    const page = toPage(rows, limit, (r) => ({ t: r.created_at.toISOString(), id: r.id }));
    return Object.assign(page, {
      items: page.items.map((r) => ({ id: r.id, item: { name: r.item_name, unit: r.unit }, kind: r.kind, status: r.status, qtyTotal: r.qty_total, qtyDistributed: r.qty_distributed, bestBefore: r.best_before, preferredMethod: r.preferred_method, createdAt: r.created_at, version: r.version })),
    });
  }

  async detail(actor: Actor, id: string) {
    const d = await this.db.selectFrom('donations').innerJoin('catalog_items', 'catalog_items.id', 'donations.catalog_item_id').selectAll('donations').select(['catalog_items.name as item_name', 'catalog_items.unit']).where('donations.id', '=', id).executeTakeFirst();
    if (!d || (actor.activeRole !== 'ADMIN' && d.donor_account_id !== actor.accountId)) throw notFound('Hibah');
    const photos = await this.db.selectFrom('donation_photos').select('file_id').where('donation_id', '=', id).execute();
    const lastDecision = await this.db.selectFrom('verification_decisions').select(['decision', 'reason_code', 'decided_at', 'appeal_window_ends_at']).where('subject_type', '=', 'HIBAH').where('subject_id', '=', id).orderBy('decided_at', 'desc').executeTakeFirst();
    return {
      id: d.id,
      item: { id: d.catalog_item_id, name: d.item_name, unit: d.unit },
      kind: d.kind,
      description: d.description,
      qtyTotal: d.qty_total,
      qtyDistributed: d.qty_distributed,
      condition: d.condition,
      isHalal: d.is_halal,
      isSealed: d.is_sealed,
      bestBefore: d.best_before,
      pickup: { lat: d.pickup_lat, lng: d.pickup_lng, districtId: d.pickup_district_id, address: this.crypto.decrypt(d.pickup_address_enc) },
      readyFrom: d.ready_from,
      readyUntil: d.ready_until,
      preferredMethod: d.preferred_method,
      status: d.status,
      photoFileIds: photos.map((p) => p.file_id),
      lastDecision: lastDecision ? { decision: lastDecision.decision, reasonCode: lastDecision.reason_code, decidedAt: lastDecision.decided_at, appealWindowEndsAt: lastDecision.appeal_window_ends_at } : null,
      createdAt: d.created_at,
      version: d.version,
    };
  }

  /** FR-024: ubah hibah. DALAM_PROSES → FIELDS_LOCKED; TERVERIFIKASI + field inti berubah → DIAJUKAN (PD-07). */
  async update(actor: Actor, id: string, dto: UpdateDonationDto, requestId: string) {
    const kind = await this.validate(this.db, dto);
    return this.database.transaction(async (tx) => {
      const d = await tx.selectFrom('donations').selectAll().where('id', '=', id).forUpdate().executeTakeFirst();
      if (!d || d.donor_account_id !== actor.accountId) throw notFound('Hibah');
      assertVersion(d.version, dto.version);
      if (d.status === 'DALAM_PROSES') throw new AppError('FIELDS_LOCKED');
      if (!['DIAJUKAN', 'PERLU_REVISI', 'TERVERIFIKASI'].includes(d.status)) throw new AppError('TRANSITION_NOT_ALLOWED', undefined, { currentStatus: d.status, transition: 'UBAH_HIBAH' });
      const v = this.values(dto, kind);
      const norm = (x: unknown) => (x instanceof Date ? x.toISOString() : x === null || x === undefined ? null : String(x));
      const changed = CORE_FIELDS.filter((k) => norm((d as Record<string, unknown>)[k]) !== norm((v as Record<string, unknown>)[k]));
      const photosBefore = (await tx.selectFrom('donation_photos').select('file_id').where('donation_id', '=', id).execute()).map((p) => p.file_id).sort();
      const photosChanged = JSON.stringify(photosBefore) !== JSON.stringify([...dto.photoFileIds].sort());
      const addressChanged = this.crypto.decrypt(d.pickup_address_enc) !== dto.pickup.address.trim();
      let to = d.status;
      let code: string | null = null;
      if (d.status === 'PERLU_REVISI') { to = 'DIAJUKAN'; code = 'T-ITM-03'; }
      else if (d.status === 'TERVERIFIKASI' && (changed.length || photosChanged || addressChanged)) { to = 'DIAJUKAN'; code = 'T-ITM-03R'; }
      await tx.updateTable('donations').set({ ...v, status: to, verified_at: to === 'DIAJUKAN' ? null : d.verified_at, version: sql`version + 1` }).where('id', '=', id).execute();
      await this.attachPhotos(tx, actor, id, dto.photoFileIds);
      const fieldChanges = changed.map((k) => ({ field: k, old: norm((d as Record<string, unknown>)[k]), new: norm((v as Record<string, unknown>)[k]) }));
      if (code) await this.transitions.record(tx, { objectType: 'DONATION', objectId: id, from: d.status, to, code, action: code === 'T-ITM-03' ? 'ITEM_RESUBMITTED' : 'ITEM_REVERIFICATION_REQUIRED', actor: DONOR(actor), requestId, change: { fieldChanges } });
      return { id, status: to, reverificationRequired: code === 'T-ITM-03R', version: d.version + 1 };
    });
  }

  /** T-ITM-07: tarik hibah. Matching DICOCOKKAN ikut dibatalkan; DISETUJUI_DONATUR → batalkan lewat pengiriman. */
  async withdraw(actor: Actor, id: string, requestId: string) {
    return this.database.transaction(async (tx) => {
      const d0 = await tx.selectFrom('donations').select(['donor_account_id']).where('id', '=', id).executeTakeFirst();
      if (!d0 || d0.donor_account_id !== actor.accountId) throw notFound('Hibah');
      const m = await tx.selectFrom('matches').select(['id', 'status']).where('donation_id', '=', id).where('status', 'in', ['DICOCOKKAN', 'DISETUJUI_DONATUR']).executeTakeFirst();
      if (m?.status === 'DISETUJUI_DONATUR') throw new AppError('ACTIVE_TRANSACTIONS', 'Hibah sudah disetujui untuk dikirim; batalkan melalui halaman pengiriman.', { types: ['PENGIRIMAN'] });
      let cancelledMatch = false;
      if (m) cancelledMatch = await this.matchCancel.endPendingMatch(tx, m.id, 'DIBATALKAN', 'HIBAH_DITARIK', DONOR(actor), requestId, { releaseDonation: false });
      const d = await tx.selectFrom('donations').select(['status']).where('id', '=', id).forUpdate().executeTakeFirstOrThrow();
      if (!['DIAJUKAN', 'PERLU_REVISI', 'TERVERIFIKASI', 'DALAM_PROSES'].includes(d.status)) throw new AppError('TRANSITION_NOT_ALLOWED', undefined, { currentStatus: d.status, transition: 'T-ITM-07' });
      await tx.updateTable('donations').set({ status: 'DITARIK', version: sql`version + 1` }).where('id', '=', id).execute();
      await this.transitions.record(tx, { objectType: 'DONATION', objectId: id, from: d.status, to: 'DITARIK', code: 'T-ITM-07', action: 'ITEM_WITHDRAWN', actor: DONOR(actor), requestId });
      return { id, status: 'DITARIK', cancelledMatch };
    });
  }
}
