import { Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { AppError, notFound } from '../../common/errors/app-error';
import type { Actor } from '../../common/request-context';
import { assertNoConflict } from '../../common/utils/guards';
import { DatabaseService, Db, Tx } from '../../database/database.service';
import type { DeliveryMethod, PaymentMode, ShipmentStatus } from '../../database/db.types';
import { Clock, HOUR, addMs } from '../../infrastructure/clock/clock';
import { CryptoService } from '../../infrastructure/crypto/crypto.service';
import { AuditActorRef, AuditService, SYSTEM_ACTOR, auditActorOf } from '../audit/audit.service';
import { displayStep } from '../domain/display-step';
import { FilesService } from '../files/files.service';
import { BusinessConfigService } from '../platform/business-config.service';
import { OutboxService } from '../platform/outbox.service';
import { TransitionsService } from '../platform/transitions.service';
import type { BookingDto, Method1DetailsDto, Method2DetailsDto, ReceiptDto } from './shipments.dto';

/** Konteks pengiriman: data match/hibah/pengajuan untuk otorisasi & efek berantai. */
interface Ctx {
  id: string; status: ShipmentStatus; method: DeliveryMethod; version: number; approved_fee: string | null; actual_fee: string | null; booking_ref: string | null;
  courier_service_id: string | null; courier_name: string | null; fee_to_org: boolean | null; m1_mode: string | null; payment_status: string | null; qty_received: number | null;
  match_id: string; match_status: string; qty_allocated: number; donor_label: string | null; donation_id: string; donor_account_id: string; donation_kind: 'BARANG' | 'MAKANAN';
  best_before: Date | null; aid_request_id: string; organization_id: string; item_name: string; unit: string;
}

type Audience = 'DONOR' | 'CP' | 'ADMIN';
const PRE_DISPATCH: ShipmentStatus[] = ['MENUNGGU_RINCIAN', 'MENUNGGU_PERSETUJUAN_ONGKIR', 'SIAP_DIKIRIM', 'KURIR_DIPESAN', 'MENUNGGU_PERSETUJUAN_ULANG'];

@Injectable()
export class ShipmentsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly transitions: TransitionsService,
    private readonly outbox: OutboxService,
    private readonly files: FilesService,
    private readonly config: BusinessConfigService,
  ) {}

  private get db(): Db {
    return this.database.db;
  }

  private async ctx(db: Db | Tx, id: string, lock = false): Promise<Ctx> {
    const q = db
      .selectFrom('shipments')
      .innerJoin('matches', 'matches.id', 'shipments.match_id')
      .innerJoin('donations', 'donations.id', 'matches.donation_id')
      .innerJoin('catalog_items', 'catalog_items.id', 'donations.catalog_item_id')
      .innerJoin('aid_requests', 'aid_requests.id', 'matches.aid_request_id')
      .select([
        'shipments.id', 'shipments.status', 'shipments.method', 'shipments.version', 'shipments.approved_fee', 'shipments.actual_fee', 'shipments.booking_ref', 'shipments.courier_service_id', 'shipments.courier_name', 'shipments.fee_to_org', 'shipments.m1_mode', 'shipments.payment_status', 'shipments.qty_received',
        'matches.id as match_id', 'matches.status as match_status', 'matches.qty_allocated', 'matches.donor_label', 'donations.id as donation_id', 'donations.donor_account_id', 'donations.kind as donation_kind', 'donations.best_before',
        'aid_requests.id as aid_request_id', 'aid_requests.organization_id', 'catalog_items.name as item_name', 'catalog_items.unit',
      ])
      .where('shipments.id', '=', id);
    const row = await (lock ? q.forUpdate('shipments') : q).executeTakeFirst();
    if (!row) throw notFound('Pengiriman');
    return row as Ctx;
  }

  /** Daftar pengiriman untuk Admin (antrean kerja tahap 5–6). Hanya ringkasan; detail lewat GET /shipments/:id. */
  async adminList(status?: string) {
    let q = this.db
      .selectFrom('shipments')
      .innerJoin('matches', 'matches.id', 'shipments.match_id')
      .innerJoin('donations', 'donations.id', 'matches.donation_id')
      .innerJoin('catalog_items', 'catalog_items.id', 'donations.catalog_item_id')
      .innerJoin('aid_requests', 'aid_requests.id', 'matches.aid_request_id')
      .innerJoin('organizations', 'organizations.id', 'aid_requests.organization_id')
      .select(['shipments.id', 'shipments.status', 'shipments.method', 'shipments.updated_at', 'shipments.created_at', 'matches.qty_allocated', 'matches.donor_label', 'catalog_items.name as item_name', 'catalog_items.unit', 'organizations.name as org_name']);
    if (status) q = q.where('shipments.status', '=', status as ShipmentStatus);
    const rows = await q.orderBy('shipments.updated_at', 'desc').limit(100).execute();
    return rows.map((r) => ({ id: r.id, status: r.status, method: r.method, item: { name: r.item_name, unit: r.unit, qtyAllocated: r.qty_allocated }, organizationName: r.org_name, donorLabel: r.donor_label ?? 'Donatur', updatedAt: r.updated_at, createdAt: r.created_at }));
  }

  private audienceOf(actor: Actor, c: Ctx): Audience {
    if (actor.activeRole === 'ADMIN') return 'ADMIN';
    if (actor.activeRole === 'DONATUR' && c.donor_account_id === actor.accountId) return 'DONOR';
    if (actor.activeRole === 'CP' && actor.membership?.organizationId === c.organization_id && actor.membership.status === 'TERVERIFIKASI') return 'CP';
    throw notFound('Pengiriman');
  }

  private assertDonor(actor: Actor, c: Ctx) {
    if (actor.activeRole !== 'DONATUR' || c.donor_account_id !== actor.accountId) throw notFound('Pengiriman');
  }

  private assertCp(actor: Actor, c: Ctx) {
    if (actor.activeRole !== 'CP' || actor.membership?.organizationId !== c.organization_id) throw notFound('Pengiriman');
  }

  private who(actor: Actor): AuditActorRef {
    return auditActorOf(actor);
  }

  private notAllowed(c: Ctx, transition: string): never {
    throw new AppError('TRANSITION_NOT_ALLOWED', undefined, { currentStatus: c.status, transition });
  }

  private async setStatus(tx: Tx, c: Ctx, to: ShipmentStatus, code: string, action: string, actor: AuditActorRef, requestId: string | null, extra: Record<string, unknown> = {}, reasonCode?: string) {
    await tx.updateTable('shipments').set({ ...extra, status: to, version: sql`version + 1` }).where('id', '=', c.id).execute();
    await this.transitions.record(tx, { objectType: 'SHIPMENT', objectId: c.id, from: c.status, to, code, action, actor, reasonCode: reasonCode ?? null, requestId });
  }

  private async cpAccounts(tx: Tx | Db, organizationId: string, permission?: 'SETUJUI_ONGKIR' | 'KELOLA_PENERIMAAN'): Promise<string[]> {
    const rows = await tx.selectFrom('cp_memberships').select(['id', 'account_id', 'role']).where('organization_id', '=', organizationId).where('status', '=', 'TERVERIFIKASI').execute();
    if (!permission) return rows.map((r) => r.account_id!).filter(Boolean);
    const perms = await tx.selectFrom('cp_permissions').select(['membership_id']).where('permission', '=', permission).where('membership_id', 'in', rows.length ? rows.map((r) => r.id) : ['00000000-0000-0000-0000-000000000000']).execute();
    return rows.filter((r) => r.role === 'PRIMARY' || perms.some((p) => p.membership_id === r.id)).map((r) => r.account_id!).filter(Boolean);
  }

  private async quoteDeadline(c: Ctx): Promise<Date> {
    const cfg = await this.config.active(this.db);
    return addMs(this.clock.now(), (c.donation_kind === 'MAKANAN' ? cfg.params.timeouts.TO04_quoteFoodHours : cfg.params.timeouts.TO03_quoteGoodsHours) * HOUR);
  }

  private async proposeQuote(tx: Tx, c: Ctx, actor: Actor, amount: number, paymentMode: PaymentMode, courier: { id?: string | null; label?: string | null }, breakdown: string | undefined, requestId: string, supersedes?: string | null) {
    const deadline = await this.quoteDeadline(c);
    const q = await tx
      .insertInto('shipping_quotes')
      .values({ shipment_id: c.id, amount: String(amount), courier_service_id: courier.id ?? null, courier_label: courier.label ?? null, payment_mode: paymentMode, proposed_by_role: actor.activeRole === 'ADMIN' ? 'ADMIN' : 'DONATUR', proposed_by: actor.accountId, deadline, supersedes_quote_id: supersedes ?? null })
      .returning(['id', 'version'])
      .executeTakeFirstOrThrow();
    await this.transitions.record(tx, { objectType: 'SHIPPING_QUOTE', objectId: q.id, from: null, to: 'DIAJUKAN', code: 'T-QUO-01', action: 'QUOTE_PROPOSED', actor: this.who(actor), requestId, change: breakdown ? { freeText: { feeBreakdown: breakdown }, fieldChanges: [{ field: 'amount', old: null, new: amount }] } : undefined });
    const cps = await this.cpAccounts(tx, c.organization_id, 'SETUJUI_ONGKIR');
    await this.outbox.emit(tx, 'QUOTE_PROPOSED', 'SHIPMENT', c.id, cps.map((a) => ({ accountId: a, title: 'Perlu persetujuan ongkir', body: `Ongkir Rp${amount.toLocaleString('id-ID')} menunggu persetujuan Anda.`, linkType: 'SHIPMENT', linkId: c.id, whatsapp: true })));
    return { id: q.id, deadline, version: q.version };
  }

  private async cancelActiveQuotes(tx: Tx, shipmentId: string, actor: AuditActorRef, requestId: string | null, statuses: ('DIAJUKAN' | 'DISETUJUI')[] = ['DIAJUKAN', 'DISETUJUI']) {
    const qs = await tx.updateTable('shipping_quotes').set({ status: 'DIBATALKAN', decided_at: this.clock.now(), version: sql`version + 1` }).where('shipment_id', '=', shipmentId).where('status', 'in', statuses).returning(['id', 'status']).execute();
    for (const q of qs) await this.transitions.record(tx, { objectType: 'SHIPPING_QUOTE', objectId: q.id, from: null, to: 'DIBATALKAN', code: 'T-QUO-06', action: 'QUOTE_CANCELLED', actor, requestId });
  }

  // ------------------------------------------------------------------ Proyeksi per audiens
  async view(actor: Actor, id: string) {
    const c = await this.ctx(this.db, id);
    const aud = this.audienceOf(actor, c);
    const r = await this.db.selectFrom('aid_requests').select(['status', 'qty_requested', 'qty_fulfilled']).where('id', '=', c.aid_request_id).executeTakeFirstOrThrow();
    const step = displayStep(r.status === 'DALAM_PROSES' ? 'DALAM_PROSES' : r.status, c.match_status, c.status, { fulfilled: r.qty_fulfilled, requested: r.qty_requested });
    const quotes = await this.db.selectFrom('shipping_quotes').leftJoin('courier_services', 'courier_services.id', 'shipping_quotes.courier_service_id').select(['shipping_quotes.id', 'shipping_quotes.amount', 'shipping_quotes.status', 'shipping_quotes.payment_mode', 'shipping_quotes.deadline', 'shipping_quotes.version', 'shipping_quotes.courier_label', 'courier_services.name as courier_service', 'shipping_quotes.created_at']).where('shipment_id', '=', id).orderBy('shipping_quotes.created_at').execute();
    const pending = quotes.find((q) => q.status === 'DIAJUKAN');
    const fmtQuote = (q: (typeof quotes)[number]) => ({ id: q.id, amount: Number(q.amount), courierService: q.courier_service ?? q.courier_label, paymentMode: q.payment_mode, status: q.status, deadline: q.deadline, version: q.version });
    const s = await this.db.selectFrom('shipments').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
    const receipt = await this.db.selectFrom('receipt_confirmations').select(['qty_received', 'qty_ok', 'fit_ok', 'rating', 'prayer_text', 'prayer_public', 'created_at']).where('shipment_id', '=', id).executeTakeFirst();
    const base = {
      id: c.id,
      status: c.status,
      displayStep: step.step,
      displayLabel: step.label,
      method: c.method,
      item: { name: c.item_name, unit: c.unit, qtyAllocated: c.qty_allocated },
      pendingQuote: pending ? fmtQuote(pending) : null,
      approvedFee: s.approved_fee === null ? null : Number(s.approved_fee),
      paymentStatus: s.payment_status,
      eta: s.eta,
      pickupSchedule: s.pickup_schedule,
      dispatchedAt: s.dispatched_at,
      receivedAt: s.received_at,
      completedAt: s.completed_at,
      receipt: receipt ? { qtyReceived: receipt.qty_received, qtyOk: receipt.qty_ok, fitOk: receipt.fit_ok, rating: receipt.rating, at: receipt.created_at } : null,
      version: s.version,
    };
    if (aud === 'CP') {
      // FR-136: CpShipmentView TIDAK memuat identitas, kontak, alamat jemput, atau ID akun Donatur.
      return { ...base, proofRequests: await this.pendingProofRequests(id, 'BUKTI_TERIMA'), donor: { label: c.donor_label ?? 'Donatur' }, courier: { name: s.courier_name, trackingNo: s.tracking_no, bookingRef: s.booking_ref, bookedBy: s.booked_by } };
    }
    const org = await this.db.selectFrom('organizations').innerJoin('org_categories', 'org_categories.code', 'organizations.category_code').innerJoin('districts', 'districts.id', 'organizations.district_id').select(['organizations.name', 'organizations.address_line', 'org_categories.label', 'districts.name as district']).where('organizations.id', '=', c.organization_id).executeTakeFirstOrThrow();
    const recipient = c.method === 'METODE_1' || aud === 'ADMIN' ? { organizationName: org.name, deliveryAddress: org.address_line, category: org.label, districtName: org.district } : { category: org.label, districtName: org.district };
    const common = { ...base, recipient, quotes: quotes.map(fmtQuote), courier: { name: s.courier_name, trackingNo: s.tracking_no, bookingRef: s.booking_ref, bookedBy: s.booked_by, m1Mode: s.m1_mode, feeToOrg: s.fee_to_org, feeDeclarationAt: s.fee_declaration_at } };
    if (aud === 'DONOR') return { ...common, proofRequests: await this.pendingProofRequests(id, 'BUKTI_KIRIM', actor.accountId), donationId: c.donation_id, matchId: c.match_id };
    // FR-048: Admin melihat daftar bukti untuk memeriksa / meminta unggah ulang.
    const proofs = await this.db.selectFrom('shipment_proofs').innerJoin('files', 'files.id', 'shipment_proofs.file_id').select(['files.id', 'shipment_proofs.kind', 'files.content_type', 'files.status', 'files.created_at', 'shipment_proofs.reupload_requested_at', 'shipment_proofs.reupload_reason', 'shipment_proofs.replaced_by_file_id', 'shipment_proofs.replaced_at']).where('shipment_proofs.shipment_id', '=', id).orderBy('files.created_at').execute();
    return { ...common, proofs: proofs.map((f) => ({ fileId: f.id, kind: f.kind, contentType: f.content_type, status: f.status, uploadedAt: f.created_at, reuploadRequestedAt: f.reupload_requested_at, reuploadReason: f.reupload_reason, replacedByFileId: f.replaced_by_file_id, replacedAt: f.replaced_at })), donationId: c.donation_id, matchId: c.match_id, aidRequestId: c.aid_request_id, organizationId: c.organization_id, actualFee: s.actual_fee === null ? null : Number(s.actual_fee), courierContact: this.crypto.decrypt(s.courier_contact_enc), paidAmountReported: s.paid_amount_reported === null ? null : Number(s.paid_amount_reported) };
  }

  // ------------------------------------------------------------------ Metode 1 (FR-091)
  async method1Details(actor: Actor, id: string, dto: Method1DetailsDto, requestId: string) {
    return this.database.transaction(async (tx) => {
      const c = await this.ctx(tx, id, true);
      this.assertDonor(actor, c);
      if (c.method !== 'METODE_1') throw new AppError('BUSINESS_RULE_VIOLATION', 'Pengiriman ini memakai Metode 2.');
      if (c.status !== 'MENUNGGU_RINCIAN') this.notAllowed(c, 'T-SHP-02');
      const now = this.clock.now();
      if (dto.mode === 'KURIR_PIHAK_KETIGA') {
        if (!dto.courierName) throw new AppError('VALIDATION_ERROR', undefined, [{ field: 'courierName', message: 'wajib untuk kurir pihak ketiga' }]);
        if (dto.feeToOrg === undefined) throw new AppError('FEE_DECLARATION_REQUIRED');
      }
      const feeToOrg = dto.mode === 'KURIR_PIHAK_KETIGA' ? dto.feeToOrg! : false;
      const base = { m1_mode: dto.mode, courier_name: dto.courierName ?? null, tracking_no: dto.trackingNo ?? null, eta: new Date(dto.eta), fee_to_org: feeToOrg };
      if (!feeToOrg) {
        // Aturan B: ongkir Rp0 bagi organisasi → simpan pernyataan Donatur (fee_declaration_at), langsung SIAP_DIKIRIM.
        await this.setStatus(tx, c, 'SIAP_DIKIRIM', 'T-SHP-02a', 'SHIPMENT_DETAILS_M1', this.who(actor), requestId, { ...base, fee_declaration_at: now, approved_fee: '0' }, dto.mode);
        await this.audit.record(tx, { actor: this.who(actor), action: 'FEE_DECLARATION_RECORDED', objectType: 'SHIPMENT', objectId: c.id, reasonCode: 'RP0_UNTUK_ORGANISASI', requestId });
        return { id: c.id, status: 'SIAP_DIKIRIM', feeToOrg: false, feeDeclarationAt: now };
      }
      if (!dto.feeAmount || !dto.feeBreakdown || !dto.paymentMode) throw new AppError('VALIDATION_ERROR', 'Ongkir yang dibebankan ke organisasi wajib disertai jumlah, rincian biaya, dan cara bayar.', [{ field: 'feeAmount', message: 'wajib > 0' }, { field: 'feeBreakdown', message: 'wajib' }, { field: 'paymentMode', message: 'wajib' }].filter((e) => !(dto as unknown as Record<string, unknown>)[e.field]));
      await this.setStatus(tx, c, 'MENUNGGU_PERSETUJUAN_ONGKIR', 'T-SHP-02b', 'SHIPMENT_DETAILS_M1', this.who(actor), requestId, { ...base, fee_declaration_at: now }, dto.mode);
      const q = await this.proposeQuote(tx, c, actor, dto.feeAmount, dto.paymentMode, { label: dto.courierName }, dto.feeBreakdown, requestId);
      return { id: c.id, status: 'MENUNGGU_PERSETUJUAN_ONGKIR', feeToOrg: true, quote: { id: q.id, amount: dto.feeAmount, deadline: q.deadline, version: q.version } };
    });
  }

  async methodChange(actor: Actor, id: string, method: DeliveryMethod, ack: boolean | undefined, requestId: string) {
    return this.database.transaction(async (tx) => {
      const c = await this.ctx(tx, id, true);
      this.assertDonor(actor, c);
      if (!['MENUNGGU_RINCIAN', 'MENUNGGU_PERSETUJUAN_ONGKIR'].includes(c.status)) this.notAllowed(c, 'GANTI_METODE');
      if (c.method === method) throw new AppError('VALIDATION_ERROR', 'Metode sama dengan yang sekarang.');
      const anon = await tx.selectFrom('matches').select('donor_anonymous').where('id', '=', c.match_id).executeTakeFirstOrThrow();
      if (method === 'METODE_1' && anon.donor_anonymous && ack !== true) throw new AppError('VALIDATION_ERROR', 'Konfirmasi peringatan anonimitas untuk Metode 1.', [{ field: 'acknowledgedAnonymityWarning', message: 'wajib true' }]);
      await this.cancelActiveQuotes(tx, c.id, this.who(actor), requestId);
      await tx.updateTable('matches').set({ delivery_method: method, version: sql`version + 1` }).where('id', '=', c.match_id).execute();
      await tx.updateTable('shipments').set({ method, status: 'MENUNGGU_RINCIAN', m1_mode: null, fee_to_org: null, fee_declaration_at: null, courier_name: null, tracking_no: null, courier_service_id: null, approved_fee: null, version: sql`version + 1` }).where('id', '=', c.id).execute();
      await this.transitions.record(tx, { objectType: 'SHIPMENT', objectId: c.id, from: c.status, to: 'MENUNGGU_RINCIAN', code: 'FR-125', action: 'SHIPMENT_METHOD_CHANGED', actor: this.who(actor), reasonCode: method, requestId });
      if (method === 'METODE_1') await this.audit.record(tx, { actor: this.who(actor), action: 'DATA_DISCLOSED', objectType: 'ORGANIZATION', objectId: c.organization_id, reasonCode: 'METODE_1_TO_DONOR', requestId });
      return { id: c.id, method, status: 'MENUNGGU_RINCIAN' };
    });
  }

  // ------------------------------------------------------------------ Metode 2 (FR-092)
  async method2Details(actor: Actor, id: string, dto: Method2DetailsDto, requestId: string) {
    return this.database.transaction(async (tx) => {
      const c = await this.ctx(tx, id, true);
      await assertNoConflict(tx, actor.accountId, [{ type: 'ORGANISASI', id: c.organization_id }, { type: 'DONATUR', id: c.donor_account_id }]);
      if (c.method !== 'METODE_2') throw new AppError('BUSINESS_RULE_VIOLATION', 'Pengiriman ini memakai Metode 1.');
      if (c.status !== 'MENUNGGU_RINCIAN') this.notAllowed(c, 'T-SHP-03');
      if (dto.version !== undefined && dto.version !== c.version) throw new AppError('VERSION_CONFLICT');
      const courier = await tx.selectFrom('courier_services').select(['id', 'name', 'type', 'supports_cod', 'active']).where('id', '=', dto.courierServiceId).executeTakeFirst();
      if (!courier?.active) throw new AppError('VALIDATION_ERROR', undefined, [{ field: 'courierServiceId', message: 'tidak aktif' }]);
      if (dto.estimatedFee === 0 && courier.type !== 'RELAWAN') throw new AppError('VALIDATION_ERROR', 'Ongkir Rp0 hanya untuk relawan.', [{ field: 'estimatedFee', message: '> 0' }]);
      if (!courier.supports_cod && dto.paymentMode === 'BAYAR_DI_TUJUAN') throw new AppError('VALIDATION_ERROR', 'Jasa ini tidak mendukung bayar di tujuan; gunakan DIBAYAR_ORG_SAAT_PESAN (dipesankan Admin).', [{ field: 'paymentMode', message: 'DIBAYAR_ORG_SAAT_PESAN' }]);
      const base = { courier_service_id: courier.id, courier_name: courier.name, pickup_schedule: new Date(dto.pickupSchedule) };
      if (dto.estimatedFee === 0) {
        await this.setStatus(tx, c, 'SIAP_DIKIRIM', 'T-SHP-03b', 'SHIPMENT_DETAILS_M2', this.who(actor), requestId, { ...base, approved_fee: '0' }, 'RELAWAN_RP0');
        return { id: c.id, status: 'SIAP_DIKIRIM', quote: null };
      }
      await this.setStatus(tx, c, 'MENUNGGU_PERSETUJUAN_ONGKIR', 'T-SHP-03', 'SHIPMENT_DETAILS_M2', this.who(actor), requestId, base);
      const q = await this.proposeQuote(tx, c, actor, dto.estimatedFee, dto.paymentMode, { id: courier.id, label: courier.name }, dto.feeBreakdown, requestId);
      return { id: c.id, status: 'MENUNGGU_PERSETUJUAN_ONGKIR', quote: { id: q.id, amount: dto.estimatedFee, deadline: q.deadline, version: q.version } };
    });
  }

  // ------------------------------------------------------------------ Persetujuan ongkir (FR-094)
  async decideQuote(actor: Actor, id: string, quoteId: string, approve: boolean, version: number | undefined, reasonCode: string | undefined, requestId: string) {
    return this.database.transaction(async (tx) => {
      const c = await this.ctx(tx, id, true);
      this.assertCp(actor, c);
      const q = await tx.selectFrom('shipping_quotes').selectAll().where('id', '=', quoteId).where('shipment_id', '=', id).forUpdate().executeTakeFirst();
      if (!q) throw notFound('Penawaran ongkir');
      if (q.status !== 'DIAJUKAN') throw new AppError('ALREADY_DECIDED', undefined, { currentStatus: q.status });
      if (version !== undefined && version !== q.version) throw new AppError('VERSION_CONFLICT');
      if (q.deadline <= this.clock.now()) throw new AppError('DEADLINE_PASSED');
      if (!['MENUNGGU_PERSETUJUAN_ONGKIR', 'MENUNGGU_PERSETUJUAN_ULANG'].includes(c.status)) this.notAllowed(c, approve ? 'T-QUO-02' : 'T-QUO-03');
      const who: AuditActorRef = { accountId: actor.accountId, role: actor.membership?.role === 'PRIMARY' ? 'CP_UTAMA' : 'CP_OPERASIONAL' };
      const now = this.clock.now();
      await tx.updateTable('shipping_quotes').set({ status: approve ? 'DISETUJUI' : 'DITOLAK', decided_at: now, decided_by_membership_id: actor.membership!.id, decision_reason_code: reasonCode ?? null, version: sql`version + 1` }).where('id', '=', q.id).execute();
      await this.transitions.record(tx, { objectType: 'SHIPPING_QUOTE', objectId: q.id, from: 'DIAJUKAN', to: approve ? 'DISETUJUI' : 'DITOLAK', code: approve ? 'T-QUO-02' : 'T-QUO-03', action: approve ? 'QUOTE_APPROVED' : 'QUOTE_REJECTED', actor: who, reasonCode: reasonCode ?? null, requestId });
      let to: ShipmentStatus;
      let code: string;
      if (approve) {
        to = c.status === 'MENUNGGU_PERSETUJUAN_ULANG' && c.booking_ref ? 'KURIR_DIPESAN' : 'SIAP_DIKIRIM';
        code = c.status === 'MENUNGGU_PERSETUJUAN_ULANG' ? 'T-SHP-08' : 'T-SHP-04';
        await this.setStatus(tx, c, to, code, 'FEE_APPROVED', who, requestId, { approved_fee: q.amount, fee_to_org: true });
      } else {
        to = 'MENUNGGU_RINCIAN';
        code = c.status === 'MENUNGGU_PERSETUJUAN_ULANG' ? 'T-SHP-09' : 'T-SHP-05';
        await this.cancelActiveQuotes(tx, c.id, who, requestId, ['DISETUJUI']);
        await this.setStatus(tx, c, to, code, 'FEE_REJECTED', who, requestId, { approved_fee: null, booking_ref: null, booked_by: null, actual_fee: null, courier_contact_enc: null }, reasonCode);
      }
      const notify = c.method === 'METODE_1' ? [c.donor_account_id] : [];
      await this.outbox.emit(tx, approve ? 'QUOTE_APPROVED' : 'QUOTE_REJECTED', 'SHIPMENT', c.id, notify.map((a) => ({ accountId: a, title: approve ? 'Ongkir disetujui' : 'Ongkir ditolak', body: approve ? 'Organisasi menyetujui ongkir. Silakan kirim bantuan.' : 'Organisasi menolak ongkir. Mohon perbarui rincian pengiriman.', linkType: 'SHIPMENT', linkId: c.id, whatsapp: true })));
      return { shipmentId: c.id, quoteId: q.id, quoteStatus: approve ? 'DISETUJUI' : 'DITOLAK', shipmentStatus: to };
    });
  }

  // ------------------------------------------------------------------ Pemesanan kurir (FR-124)
  async booking(actor: Actor, id: string, dto: BookingDto, byOrg: boolean, requestId: string) {
    return this.database.transaction(async (tx) => {
      const c = await this.ctx(tx, id, true);
      if (byOrg) this.assertCp(actor, c);
      else await assertNoConflict(tx, actor.accountId, [{ type: 'ORGANISASI', id: c.organization_id }, { type: 'DONATUR', id: c.donor_account_id }]);
      if (c.method !== 'METODE_2') throw new AppError('BUSINESS_RULE_VIOLATION', 'Pemesanan kurir hanya untuk Metode 2.');
      if (c.status !== 'SIAP_DIKIRIM') this.notAllowed(c, 'T-SHP-06');
      const approvedQ = await tx.selectFrom('shipping_quotes').select(['id', 'amount', 'payment_mode', 'courier_service_id']).where('shipment_id', '=', id).where('status', '=', 'DISETUJUI').executeTakeFirst();
      if (byOrg && approvedQ?.payment_mode !== 'BAYAR_DI_TUJUAN') {
        // Aturan B: bila jasa tidak mendukung bayar oleh penerima, Admin yang memesankan.
        throw new AppError('FORBIDDEN', 'Pemesanan untuk jasa ini dilakukan oleh Admin (dibayar organisasi saat pesan).');
      }
      const approved = Number(approvedQ?.amount ?? c.approved_fee ?? 0);
      const who = byOrg ? { accountId: actor.accountId, role: (actor.membership?.role === 'PRIMARY' ? 'CP_UTAMA' : 'CP_OPERASIONAL') as AuditActorRef['role'] } : this.who(actor);
      const base = { booking_ref: dto.bookingRef, courier_name: dto.courierName, courier_contact_enc: this.crypto.encrypt(dto.courierContact), tracking_no: dto.trackingNo ?? null, booked_by: byOrg ? ('ORGANISASI' as const) : ('ASA_KITA' as const) };
      if (dto.actualFee > approved) {
        // T-SHP-07: biaya naik → persetujuan ulang CP (penawaran lama DIGANTIKAN).
        if (approvedQ) {
          await tx.updateTable('shipping_quotes').set({ status: 'DIGANTIKAN', version: sql`version + 1` }).where('id', '=', approvedQ.id).execute();
          await this.transitions.record(tx, { objectType: 'SHIPPING_QUOTE', objectId: approvedQ.id, from: 'DISETUJUI', to: 'DIGANTIKAN', code: 'T-QUO-05', action: 'QUOTE_SUPERSEDED', actor: who, requestId });
        }
        await this.setStatus(tx, c, 'MENUNGGU_PERSETUJUAN_ULANG', 'T-SHP-07', 'FEE_INCREASED', who, requestId, { ...base, actual_fee: String(dto.actualFee) });
        const q = await this.proposeQuote(tx, c, actor, dto.actualFee, (approvedQ?.payment_mode as PaymentMode) ?? 'DIBAYAR_ORG_SAAT_PESAN', { id: c.courier_service_id, label: dto.courierName }, `Biaya aktual pemesanan ${dto.actualFee} > disetujui ${approved}`, requestId, approvedQ?.id);
        return { id: c.id, status: 'MENUNGGU_PERSETUJUAN_ULANG', quote: { id: q.id, amount: dto.actualFee, deadline: q.deadline, version: q.version } };
      }
      await this.setStatus(tx, c, 'KURIR_DIPESAN', 'T-SHP-06', 'COURIER_BOOKED', who, requestId, { ...base, actual_fee: String(dto.actualFee) });
      return { id: c.id, status: 'KURIR_DIPESAN', bookedBy: base.booked_by, actualFee: dto.actualFee };
    });
  }

  async feeRevision(actor: Actor, id: string, newAmount: number, breakdown: string, requestId: string) {
    return this.database.transaction(async (tx) => {
      const c = await this.ctx(tx, id, true);
      if (actor.activeRole === 'ADMIN') {
        if (c.method !== 'METODE_2') throw new AppError('FORBIDDEN', 'Revisi ongkir Metode 1 dilakukan Donatur.');
      } else {
        this.assertDonor(actor, c);
        if (c.method !== 'METODE_1') throw new AppError('FORBIDDEN', 'Revisi ongkir Metode 2 dilakukan Admin.');
      }
      if (!['SIAP_DIKIRIM', 'KURIR_DIPESAN'].includes(c.status)) this.notAllowed(c, 'T-SHP-07');
      const approved = Number(c.approved_fee ?? 0);
      if (newAmount <= approved) throw new AppError('VALIDATION_ERROR', 'Revisi hanya untuk kenaikan ongkir di atas jumlah yang disetujui.', [{ field: 'newAmount', message: `> ${approved}` }]);
      const old = await tx.selectFrom('shipping_quotes').select(['id', 'payment_mode']).where('shipment_id', '=', id).where('status', '=', 'DISETUJUI').executeTakeFirst();
      if (old) {
        await tx.updateTable('shipping_quotes').set({ status: 'DIGANTIKAN', version: sql`version + 1` }).where('id', '=', old.id).execute();
        await this.transitions.record(tx, { objectType: 'SHIPPING_QUOTE', objectId: old.id, from: 'DISETUJUI', to: 'DIGANTIKAN', code: 'T-QUO-05', action: 'QUOTE_SUPERSEDED', actor: this.who(actor), requestId });
      }
      await this.setStatus(tx, c, 'MENUNGGU_PERSETUJUAN_ULANG', 'T-SHP-07', 'FEE_INCREASED', this.who(actor), requestId, { fee_to_org: true });
      const q = await this.proposeQuote(tx, c, actor, newAmount, (old?.payment_mode as PaymentMode) ?? 'BAYAR_DI_TUJUAN', { id: c.courier_service_id, label: c.courier_name }, breakdown, requestId, old?.id);
      return { id: c.id, status: 'MENUNGGU_PERSETUJUAN_ULANG', quote: { id: q.id, amount: newAmount, deadline: q.deadline, version: q.version } };
    });
  }

  async bookingCancel(actor: Actor, id: string, reasonCode: string, requestId: string) {
    return this.database.transaction(async (tx) => {
      const c = await this.ctx(tx, id, true);
      if (c.status !== 'KURIR_DIPESAN') this.notAllowed(c, 'T-SHP-12b');
      await this.setStatus(tx, c, 'SIAP_DIKIRIM', 'T-SHP-12b', 'COURIER_BOOKING_CANCELLED', this.who(actor), requestId, { booking_ref: null, booked_by: null, courier_contact_enc: null, actual_fee: null }, reasonCode);
      return { id: c.id, status: 'SIAP_DIKIRIM' };
    });
  }

  // ------------------------------------------------------------------ Dikirim (FR-043, FR-097)
  async dispatch(actor: Actor, id: string, proofFileIds: string[], trackingNo: string | undefined, requestId: string) {
    return this.database.transaction(async (tx) => {
      const c = await this.ctx(tx, id, true);
      const isAdmin = actor.activeRole === 'ADMIN';
      if (!isAdmin) this.assertDonor(actor, c);
      if (isAdmin && c.method !== 'METODE_2') throw new AppError('FORBIDDEN', 'Metode 1 ditandai dikirim oleh Donatur.');
      const from: ShipmentStatus = c.method === 'METODE_1' ? 'SIAP_DIKIRIM' : 'KURIR_DIPESAN';
      if (c.status !== from) this.notAllowed(c, 'T-SHP-10');
      const hold = await tx.selectFrom('flags').select('id').where('subject_type', '=', 'PENGIRIMAN').where('subject_id', '=', id).where('kind', '=', 'DITAHAN').where('cleared_at', 'is', null).executeTakeFirst();
      if (hold) throw new AppError('SHIPMENT_ON_HOLD');
      await this.files.assertAttachable(tx, actor.accountId, proofFileIds, 'BUKTI_KIRIM');
      for (const f of proofFileIds) {
        await tx.insertInto('shipment_proofs').values({ shipment_id: id, file_id: f, kind: 'BUKTI_KIRIM' }).onConflict((oc) => oc.doNothing()).execute();
        await tx.updateTable('files').set({ subject_type: 'PENGIRIMAN', subject_id: id }).where('id', '=', f).execute();
      }
      // CK-SHP-01..04 dinilai otomatis dari data (checked_by = SISTEM).
      const now = this.clock.now();
      const approvedQ = await tx.selectFrom('shipping_quotes').select('amount').where('shipment_id', '=', id).where('status', '=', 'DISETUJUI').executeTakeFirst();
      const feeOk = c.method === 'METODE_1' ? !c.fee_to_org || !!approvedQ : Number(c.approved_fee ?? 0) === 0 || !!approvedQ;
      const detailsOk = c.method === 'METODE_1' ? c.m1_mode === 'ANTAR_SENDIRI' || !!c.courier_name : !!c.booking_ref;
      const foodOk = c.donation_kind !== 'MAKANAN' || (!!c.best_before && c.best_before > now);
      const results: [string, boolean | null][] = [['CK-SHP-01', feeOk], ['CK-SHP-02', detailsOk], ['CK-SHP-03', proofFileIds.length > 0], ['CK-SHP-04', c.donation_kind === 'MAKANAN' ? foodOk : null]];
      for (const [code, ok] of results) {
        await tx.insertInto('checklist_results').values({ subject_type: 'PENGIRIMAN', subject_id: id, checklist_code: 'CK-SHP', item_code: code, result: ok === null ? 'TIDAK_BERLAKU' : ok ? 'LOLOS' : 'GAGAL', checked_by: null }).execute();
      }
      const failed = results.filter(([, ok]) => ok === false).map(([code]) => code);
      if (failed.length) throw new AppError('CHECKLIST_INCOMPLETE', undefined, { missing: failed });
      await this.setStatus(tx, c, 'DIKIRIM', 'T-SHP-10', 'SHIPMENT_DISPATCHED', this.who(actor), requestId, { dispatched_at: now, ...(trackingNo ? { tracking_no: trackingNo } : {}) });
      const cps = await this.cpAccounts(tx, c.organization_id, 'KELOLA_PENERIMAAN');
      await this.outbox.emit(tx, 'SHIPMENT_DISPATCHED', 'SHIPMENT', c.id, cps.map((a) => ({ accountId: a, title: 'Bantuan dalam perjalanan', body: `${c.item_name} sedang dikirim. Konfirmasi saat sudah diterima.`, linkType: 'SHIPMENT', linkId: c.id, whatsapp: true })));
      return { id: c.id, status: 'DIKIRIM', dispatchedAt: now };
    });
  }

  // ------------------------------------------------------------------ Batal / gagal (efek berantai)
  private async releaseAfterEnd(tx: Tx, c: Ctx, who: AuditActorRef, requestId: string | null, donationTo: 'TERVERIFIKASI' | 'DITARIK' | 'TIDAK_TERSEDIA' | 'KEDALUWARSA', reason: string) {
    await tx.updateTable('matches').set({ status: 'DIBATALKAN', ended_at: this.clock.now(), end_reason: reason, version: sql`version + 1` }).where('id', '=', c.match_id).execute();
    await this.transitions.record(tx, { objectType: 'MATCH', objectId: c.match_id, from: 'DISETUJUI_DONATUR', to: 'DIBATALKAN', code: 'T-MAT-07', action: 'MATCH_CANCELLED', actor: who, reasonCode: reason, requestId });
    const r = await tx.selectFrom('aid_requests').select('status').where('id', '=', c.aid_request_id).executeTakeFirstOrThrow();
    if (r.status === 'DALAM_PROSES') {
      await tx.updateTable('aid_requests').set({ status: 'TERVERIFIKASI', version: sql`version + 1` }).where('id', '=', c.aid_request_id).execute();
      await this.transitions.record(tx, { objectType: 'AID_REQUEST', objectId: c.aid_request_id, from: 'DALAM_PROSES', to: 'TERVERIFIKASI', code: 'T-REQ-06', action: 'REQUEST_RELEASED', actor: who, reasonCode: reason, requestId });
    }
    const d = await tx.selectFrom('donations').select('status').where('id', '=', c.donation_id).executeTakeFirstOrThrow();
    if (d.status === 'DALAM_PROSES') {
      const code = donationTo === 'TERVERIFIKASI' ? 'T-ITM-06' : donationTo === 'DITARIK' ? 'T-ITM-07' : donationTo === 'KEDALUWARSA' ? 'T-ITM-08' : 'T-ITM-10';
      await tx.updateTable('donations').set({ status: donationTo, version: sql`version + 1` }).where('id', '=', c.donation_id).execute();
      await this.transitions.record(tx, { objectType: 'DONATION', objectId: c.donation_id, from: 'DALAM_PROSES', to: donationTo, code, action: donationTo === 'TERVERIFIKASI' ? 'ITEM_RELEASED' : donationTo === 'DITARIK' ? 'ITEM_WITHDRAWN' : donationTo === 'KEDALUWARSA' ? 'ITEM_EXPIRED' : 'ITEM_UNAVAILABLE', actor: who, reasonCode: reason, requestId });
    }
    const cps = await this.cpAccounts(tx, c.organization_id);
    await this.outbox.emit(tx, 'SHIPMENT_ENDED', 'SHIPMENT', c.id, [
      ...cps.map((a) => ({ accountId: a, title: 'Pengiriman tidak berlanjut', body: 'Pengiriman dibatalkan/gagal. Pengajuan Anda kembali menunggu donatur lain.', linkType: 'SHIPMENT', linkId: c.id })),
      { accountId: c.donor_account_id, title: 'Pengiriman berakhir', body: `Pengiriman dihentikan (${reason}).`, linkType: 'SHIPMENT', linkId: c.id },
    ]);
  }

  private async lockChain(tx: Tx, id: string): Promise<Ctx> {
    // Urutan kunci baku: donations → aid_requests → matches → shipments.
    const pre = await this.ctx(tx, id);
    await tx.selectFrom('donations').select('id').where('id', '=', pre.donation_id).forUpdate().execute();
    await tx.selectFrom('aid_requests').select('id').where('id', '=', pre.aid_request_id).forUpdate().execute();
    await tx.selectFrom('matches').select('id').where('id', '=', pre.match_id).forUpdate().execute();
    return this.ctx(tx, id, true);
  }

  /** T-SHP-11 oleh SISTEM (mis. makanan kedaluwarsa, T-ITM-08). Hanya status pra-DIKIRIM; selain itu tidak melakukan apa pun. */
  async systemCancelTx(tx: Tx, id: string, reasonCode: string, donationTo: 'TERVERIFIKASI' | 'KEDALUWARSA'): Promise<boolean> {
    const c = await this.lockChain(tx, id);
    if (!PRE_DISPATCH.includes(c.status)) return false;
    await this.cancelActiveQuotes(tx, c.id, SYSTEM_ACTOR, null);
    await this.setStatus(tx, c, 'DIBATALKAN', 'T-SHP-11', 'SHIPMENT_CANCELLED', SYSTEM_ACTOR, null, { end_reason_code: reasonCode }, reasonCode);
    await this.releaseAfterEnd(tx, c, SYSTEM_ACTOR, null, donationTo, reasonCode);
    return true;
  }

  /**
   * T-QUO-04 + T-SHP-05/09 (job quote.expire): penawaran DIAJUKAN lewat tenggat → KEDALUWARSA, pengiriman kembali
   * MENUNGGU_RINCIAN (booking_ref dikosongkan untuk T-SHP-09; Admin membatalkan pesanan di penyedia). Cek ulang di dalam kunci.
   */
  async expireQuoteTx(tx: Tx, quoteId: string): Promise<boolean> {
    const pre = await tx.selectFrom('shipping_quotes').select('shipment_id').where('id', '=', quoteId).executeTakeFirst();
    if (!pre) return false;
    const c = await this.ctx(tx, pre.shipment_id, true);
    const q = await tx.selectFrom('shipping_quotes').select(['id', 'status', 'deadline']).where('id', '=', quoteId).forUpdate().executeTakeFirstOrThrow();
    const now = this.clock.now();
    if (q.status !== 'DIAJUKAN' || q.deadline > now) return false;
    await tx.updateTable('shipping_quotes').set({ status: 'KEDALUWARSA', decided_at: now, version: sql`version + 1` }).where('id', '=', q.id).execute();
    await this.transitions.record(tx, { objectType: 'SHIPPING_QUOTE', objectId: q.id, from: 'DIAJUKAN', to: 'KEDALUWARSA', code: 'T-QUO-04', action: 'QUOTE_EXPIRED', actor: SYSTEM_ACTOR });
    if (!['MENUNGGU_PERSETUJUAN_ONGKIR', 'MENUNGGU_PERSETUJUAN_ULANG'].includes(c.status)) return true;
    const reapproval = c.status === 'MENUNGGU_PERSETUJUAN_ULANG';
    await this.cancelActiveQuotes(tx, c.id, SYSTEM_ACTOR, null, ['DISETUJUI']);
    await this.setStatus(tx, c, 'MENUNGGU_RINCIAN', reapproval ? 'T-SHP-09' : 'T-SHP-05', reapproval ? 'SHIPPING_FEE_REAPPROVAL_EXPIRED' : 'SHIPPING_FEE_EXPIRED', SYSTEM_ACTOR, null, { approved_fee: null, booking_ref: null, booked_by: null, actual_fee: null, courier_contact_enc: null }, 'TENGGAT_LEWAT');
    const cps = await this.cpAccounts(tx, c.organization_id, 'SETUJUI_ONGKIR');
    await this.outbox.emit(tx, 'QUOTE_EXPIRED', 'SHIPMENT', c.id, [
      ...cps.map((a) => ({ accountId: a, title: 'Persetujuan ongkir kedaluwarsa', body: 'Tenggat persetujuan ongkir terlewat. Rincian pengiriman akan diperbarui.', linkType: 'SHIPMENT', linkId: c.id })),
      ...(c.method === 'METODE_1' ? [{ accountId: c.donor_account_id, title: 'Ongkir belum disetujui', body: 'Organisasi tidak menyetujui ongkir sebelum tenggat. Mohon perbarui rincian pengiriman.', linkType: 'SHIPMENT', linkId: c.id, whatsapp: true }] : []),
    ]);
    return true;
  }

  async cancel(actor: Actor, id: string, reasonCode: string, requestId: string) {
    return this.database.transaction(async (tx) => {
      const c = await this.lockChain(tx, id);
      const isAdmin = actor.activeRole === 'ADMIN';
      if (!isAdmin) {
        this.assertDonor(actor, c);
        if (['KURIR_DIPESAN'].includes(c.status)) throw new AppError('FORBIDDEN', 'Kurir sudah dipesan; pembatalan melalui Admin.');
      }
      if (['DIKIRIM', 'DITERIMA', 'SELESAI'].includes(c.status)) throw new AppError('ALREADY_DISPATCHED');
      if (!PRE_DISPATCH.includes(c.status)) this.notAllowed(c, 'T-SHP-11');
      const who = this.who(actor);
      await this.cancelActiveQuotes(tx, c.id, who, requestId);
      await this.setStatus(tx, c, 'DIBATALKAN', 'T-SHP-11', 'SHIPMENT_CANCELLED', who, requestId, { end_reason_code: reasonCode }, reasonCode);
      await this.releaseAfterEnd(tx, c, who, requestId, reasonCode === 'BARANG_TIDAK_TERSEDIA' ? 'DITARIK' : 'TERVERIFIKASI', reasonCode);
      return { id: c.id, status: 'DIBATALKAN', donationStatus: reasonCode === 'BARANG_TIDAK_TERSEDIA' ? 'DITARIK' : 'TERVERIFIKASI', aidRequestStatus: 'TERVERIFIKASI' };
    });
  }

  async fail(actor: Actor, id: string, reasonCode: string, itemStillAvailable: boolean, requestId: string) {
    return this.database.transaction((tx) => this.failTx(tx, this.who(actor), id, reasonCode, itemStillAvailable, requestId));
  }

  /** T-SHP-12 di dalam transaksi pemanggil (dipakai juga oleh penyelesaian laporan kendala). */
  async failTx(tx: Tx, who: AuditActorRef, id: string, reasonCode: string, itemStillAvailable: boolean, requestId: string | null) {
    const c = await this.lockChain(tx, id);
    if (!['KURIR_DIPESAN', 'DIKIRIM'].includes(c.status)) this.notAllowed(c, 'T-SHP-12');
    await this.setStatus(tx, c, 'GAGAL', 'T-SHP-12', 'SHIPMENT_FAILED', who, requestId, { end_reason_code: reasonCode }, reasonCode);
    await this.releaseAfterEnd(tx, c, who, requestId, itemStillAvailable ? 'TERVERIFIKASI' : 'TIDAK_TERSEDIA', reasonCode);
    return { id: c.id, status: 'GAGAL' as const, donationStatus: itemStillAvailable ? 'TERVERIFIKASI' : 'TIDAK_TERSEDIA', aidRequestStatus: 'TERVERIFIKASI' };
  }

  /**
   * T-SHP-13 oleh Admin, HANYA untuk penyelesaian laporan kendala (FR-049) dengan bukti terima yang diunggah
   * CP terverifikasi organisasi penerima. Konfirmasi dicatat atas nama keanggotaan CP pengunggah bukti.
   */
  async receiptFromReportTx(tx: Tx, who: AuditActorRef, id: string, proofFileIds: string[], qtyReceived: number, requestId: string | null) {
    const c = await this.ctx(tx, id, true);
    if (c.status !== 'DIKIRIM') this.notAllowed(c, 'T-SHP-13');
    if (qtyReceived > c.qty_allocated) throw new AppError('VALIDATION_ERROR', undefined, [{ field: 'qtyReceived', message: `≤ ${c.qty_allocated}` }]);
    if (!proofFileIds.length) throw new AppError('EVIDENCE_REQUIRED', 'Bukti terima dari CP wajib.');
    const files = await tx.selectFrom('files').select(['id', 'owner_account_id', 'kind', 'status']).where('id', 'in', proofFileIds).execute();
    const owners = new Set(files.map((f) => f.owner_account_id));
    if (files.length !== new Set(proofFileIds).size || files.some((f) => f.kind !== 'BUKTI_TERIMA' || f.status !== 'AKTIF') || owners.size !== 1) {
      throw new AppError('VALIDATION_ERROR', 'Bukti harus berkas BUKTI_TERIMA aktif dari satu CP organisasi penerima.', [{ field: 'proofFileIds', message: 'tidak valid' }]);
    }
    const m = await tx.selectFrom('cp_memberships').select('id').where('organization_id', '=', c.organization_id).where('account_id', '=', [...owners][0]).where('status', '=', 'TERVERIFIKASI').executeTakeFirst();
    if (!m) throw new AppError('VALIDATION_ERROR', 'Bukti tidak diunggah oleh CP terverifikasi organisasi penerima.', [{ field: 'proofFileIds', message: 'bukan CP penerima' }]);
    for (const f of proofFileIds) {
      await tx.insertInto('shipment_proofs').values({ shipment_id: id, file_id: f, kind: 'BUKTI_TERIMA' }).onConflict((oc) => oc.doNothing()).execute();
      await tx.updateTable('files').set({ subject_type: 'PENGIRIMAN', subject_id: id }).where('id', '=', f).execute();
    }
    await tx.insertInto('receipt_confirmations').values({ shipment_id: id, confirmed_by_membership_id: m.id, qty_ok: qtyReceived === c.qty_allocated, fit_ok: true, qty_received: qtyReceived, rating: null, prayer_text: null, prayer_public: false }).execute();
    const now = this.clock.now();
    await this.setStatus(tx, c, 'DITERIMA', 'T-SHP-13', 'SHIPMENT_RECEIVED', who, requestId, { received_at: now, qty_received: qtyReceived }, 'LAPORAN_KENDALA');
    await this.outbox.emit(tx, 'SHIPMENT_RECEIVED', 'SHIPMENT', c.id, [{ accountId: c.donor_account_id, title: 'Bantuan sudah diterima', body: 'Penerimaan bantuan Anda dikonfirmasi setelah pemeriksaan laporan kendala.', linkType: 'SHIPMENT', linkId: c.id }]);
    return { id: c.id, status: 'DITERIMA' as const, qtyReceived, receivedAt: now };
  }

  // ------------------------------------------------------------------ Diterima (FR-045)
  async receipt(actor: Actor, id: string, dto: ReceiptDto, requestId: string) {
    return this.database.transaction(async (tx) => {
      const c = await this.ctx(tx, id, true);
      this.assertCp(actor, c);
      if (c.status !== 'DIKIRIM') this.notAllowed(c, 'T-SHP-13');
      if (dto.qtyReceived > c.qty_allocated) throw new AppError('VALIDATION_ERROR', undefined, [{ field: 'qtyReceived', message: `≤ ${c.qty_allocated}` }]);
      await this.files.assertAttachable(tx, actor.accountId, dto.photoFileIds, 'BUKTI_TERIMA');
      for (const f of dto.photoFileIds) {
        await tx.insertInto('shipment_proofs').values({ shipment_id: id, file_id: f, kind: 'BUKTI_TERIMA' }).onConflict((oc) => oc.doNothing()).execute();
        await tx.updateTable('files').set({ subject_type: 'PENGIRIMAN', subject_id: id }).where('id', '=', f).execute();
      }
      await tx.insertInto('receipt_confirmations').values({ shipment_id: id, confirmed_by_membership_id: actor.membership!.id, qty_ok: dto.qtyOk, fit_ok: dto.fitOk, qty_received: dto.qtyReceived, rating: dto.rating ?? null, prayer_text: dto.prayer ?? null, prayer_public: dto.prayerPublic ?? false }).execute();
      const now = this.clock.now();
      const who: AuditActorRef = { accountId: actor.accountId, role: actor.membership?.role === 'PRIMARY' ? 'CP_UTAMA' : 'CP_OPERASIONAL' };
      await this.setStatus(tx, c, 'DITERIMA', 'T-SHP-13', 'SHIPMENT_RECEIVED', who, requestId, { received_at: now, qty_received: dto.qtyReceived });
      await this.outbox.emit(tx, 'SHIPMENT_RECEIVED', 'SHIPMENT', c.id, [{ accountId: c.donor_account_id, title: 'Bantuan sudah diterima', body: dto.prayer && dto.prayerPublic ? `Organisasi mengonfirmasi penerimaan dan mengirim doa: "${dto.prayer}"` : 'Organisasi mengonfirmasi penerimaan bantuan Anda. Terima kasih!', linkType: 'SHIPMENT', linkId: c.id, whatsapp: true }]);
      return { id: c.id, status: 'DITERIMA', qtyReceived: dto.qtyReceived, receivedAt: now };
    });
  }

  async paymentStatus(actor: Actor, id: string, status: 'BELUM' | 'SUDAH', paidAmount: number | undefined, requestId: string) {
    return this.database.transaction(async (tx) => {
      const c = await this.ctx(tx, id, true);
      this.assertCp(actor, c);
      if (!['KURIR_DIPESAN', 'DIKIRIM', 'DITERIMA', 'SELESAI'].includes(c.status)) this.notAllowed(c, 'STATUS_BAYAR');
      await tx.updateTable('shipments').set({ payment_status: status, paid_amount_reported: paidAmount === undefined ? null : String(paidAmount), version: sql`version + 1` }).where('id', '=', id).execute();
      const who: AuditActorRef = { accountId: actor.accountId, role: actor.membership?.role === 'PRIMARY' ? 'CP_UTAMA' : 'CP_OPERASIONAL' };
      await this.audit.record(tx, { actor: who, action: 'PAYMENT_STATUS_REPORTED', objectType: 'SHIPMENT', objectId: id, reasonCode: status, requestId });
      let reportId: string | null = null;
      const approved = Number(c.approved_fee ?? 0);
      if (paidAmount !== undefined && paidAmount > approved) {
        // FR-134: selisih ongkir → laporan otomatis untuk Admin.
        const body = await this.audit.writeChange(tx, 'REPORT', id, { freeText: { body: `Organisasi membayar Rp${paidAmount}, melebihi ongkir disetujui Rp${approved}.` } });
        const rep = await tx.insertInto('reports').values({ type: 'SELISIH_ONGKIR', subject_type: 'PENGIRIMAN', subject_id: id, reporter_account_id: actor.accountId, body_ref: body.id, amount_reported: String(paidAmount - approved) }).returning('id').executeTakeFirstOrThrow();
        reportId = rep.id;
        await this.transitions.record(tx, { objectType: 'REPORT', objectId: rep.id, from: null, to: 'TERBUKA', code: 'T-RPT-01', action: 'REPORT_OPENED', actor: who, reasonCode: 'SELISIH_ONGKIR', requestId });
      }
      return { id, paymentStatus: status, paidAmount: paidAmount ?? null, discrepancyReportId: reportId };
    });
  }

  // ------------------------------------------------------------------ Selesai (FR-046) + pemenuhan
  async complete(actor: Actor, id: string, ckShp05: 'LOLOS' | 'GAGAL', note: string | undefined, requestId: string) {
    return this.database.transaction(async (tx) => {
      const c = await this.lockChain(tx, id);
      await assertNoConflict(tx, actor.accountId, [{ type: 'ORGANISASI', id: c.organization_id }, { type: 'DONATUR', id: c.donor_account_id }]);
      if (c.status !== 'DITERIMA') this.notAllowed(c, 'T-SHP-14');
      const noteRef = note ? (await this.audit.writeChange(tx, 'SHIPMENT', id, { freeText: { note } })).id : null;
      await tx.insertInto('checklist_results').values({ subject_type: 'PENGIRIMAN', subject_id: id, checklist_code: 'CK-SHP', item_code: 'CK-SHP-05', result: ckShp05, checked_by: actor.accountId, note_ref: noteRef }).execute();
      if (ckShp05 !== 'LOLOS') throw new AppError('CHECKLIST_INCOMPLETE', 'CK-SHP-05 belum lolos; minta unggah ulang bukti terima.', { missing: ['CK-SHP-05'] });
      const who = this.who(actor);
      const now = this.clock.now();
      const qtyReceived = c.qty_received ?? 0;
      await this.setStatus(tx, c, 'SELESAI', 'T-SHP-14', 'SHIPMENT_COMPLETED', who, requestId, { completed_at: now });
      await tx.updateTable('matches').set({ status: 'TUNTAS', ended_at: now, version: sql`version + 1` }).where('id', '=', c.match_id).execute();
      await this.transitions.record(tx, { objectType: 'MATCH', objectId: c.match_id, from: 'DISETUJUI_DONATUR', to: 'TUNTAS', code: 'T-MAT-05', action: 'MATCH_FULFILLED', actor: who, requestId });
      const r = await tx.selectFrom('aid_requests').select(['qty_requested', 'qty_fulfilled', 'status']).where('id', '=', c.aid_request_id).executeTakeFirstOrThrow();
      const fulfilled = Math.min(r.qty_requested, r.qty_fulfilled + qtyReceived);
      const reqTo = fulfilled >= r.qty_requested ? 'TERPENUHI' : 'TERVERIFIKASI';
      await tx.updateTable('aid_requests').set({ qty_fulfilled: fulfilled, status: reqTo, version: sql`version + 1` }).where('id', '=', c.aid_request_id).execute();
      await this.transitions.record(tx, { objectType: 'AID_REQUEST', objectId: c.aid_request_id, from: r.status, to: reqTo, code: reqTo === 'TERPENUHI' ? 'T-REQ-08' : 'T-REQ-06', action: reqTo === 'TERPENUHI' ? 'REQUEST_FULFILLED' : 'REQUEST_PARTIALLY_FULFILLED', actor: who, requestId });
      const d = await tx.selectFrom('donations').select(['qty_total', 'qty_distributed', 'status']).where('id', '=', c.donation_id).executeTakeFirstOrThrow();
      const distributed = Math.min(d.qty_total, d.qty_distributed + c.qty_allocated);
      const donTo = distributed >= d.qty_total ? 'TERSALURKAN' : 'TERVERIFIKASI';
      await tx.updateTable('donations').set({ qty_distributed: distributed, status: donTo, version: sql`version + 1` }).where('id', '=', c.donation_id).execute();
      await this.transitions.record(tx, { objectType: 'DONATION', objectId: c.donation_id, from: d.status, to: donTo, code: donTo === 'TERSALURKAN' ? 'T-ITM-09' : 'T-ITM-06', action: donTo === 'TERSALURKAN' ? 'ITEM_DISTRIBUTED' : 'ITEM_PARTIALLY_DISTRIBUTED', actor: who, requestId });
      const cps = await this.cpAccounts(tx, c.organization_id);
      await this.outbox.emit(tx, 'SHIPMENT_COMPLETED', 'SHIPMENT', c.id, [
        { accountId: c.donor_account_id, title: 'Penyaluran selesai', body: 'Bantuan Anda telah tersalurkan. Terima kasih!', linkType: 'SHIPMENT', linkId: c.id },
        ...cps.map((a) => ({ accountId: a, title: 'Penyaluran selesai', body: reqTo === 'TERPENUHI' ? 'Kebutuhan Anda telah terpenuhi.' : `${fulfilled} dari ${r.qty_requested} terpenuhi.`, linkType: 'SHIPMENT', linkId: c.id })),
      ]);
      return { id: c.id, status: 'SELESAI', aidRequest: { id: c.aid_request_id, status: reqTo, qtyFulfilled: fulfilled }, donation: { id: c.donation_id, status: donTo, qtyDistributed: distributed } };
    });
  }

  /** Bukti yang sedang diminta unggah ulang dan belum diganti (untuk CP: bukti terima; untuk Donatur: bukti kirim miliknya). */
  private async pendingProofRequests(shipmentId: string, kind: 'BUKTI_KIRIM' | 'BUKTI_TERIMA', ownerAccountId?: string) {
    let q = this.db
      .selectFrom('shipment_proofs')
      .innerJoin('files', 'files.id', 'shipment_proofs.file_id')
      .select(['shipment_proofs.file_id', 'shipment_proofs.kind', 'shipment_proofs.reupload_reason', 'shipment_proofs.reupload_requested_at'])
      .where('shipment_proofs.shipment_id', '=', shipmentId)
      .where('shipment_proofs.kind', '=', kind)
      .where('shipment_proofs.reupload_requested_at', 'is not', null)
      .where('shipment_proofs.replaced_by_file_id', 'is', null);
    if (ownerAccountId) q = q.where('files.owner_account_id', '=', ownerAccountId);
    const rows = await q.orderBy('shipment_proofs.reupload_requested_at').execute();
    return rows.map((r) => ({ fileId: r.file_id, kind: r.kind, reason: r.reupload_reason, requestedAt: r.reupload_requested_at }));
  }

  async replaceProof(actor: Actor, id: string, oldFileId: string, newFileId: string, requestId: string) {
    return this.database.transaction(async (tx) => {
      const c = await this.ctx(tx, id);
      const aud = this.audienceOf(actor, c);
      const p = await tx.selectFrom('shipment_proofs').innerJoin('files', 'files.id', 'shipment_proofs.file_id').select(['shipment_proofs.kind', 'shipment_proofs.reupload_requested_at', 'shipment_proofs.replaced_by_file_id', 'files.owner_account_id']).where('shipment_proofs.shipment_id', '=', id).where('shipment_proofs.file_id', '=', oldFileId).forUpdate().executeTakeFirst();
      if (!p) throw notFound('Bukti');
      if (p.replaced_by_file_id) throw new AppError('TRANSITION_NOT_ALLOWED', 'Bukti ini sudah diganti.');
      if (!p.reupload_requested_at) throw new AppError('TRANSITION_NOT_ALLOWED', 'Admin tidak meminta bukti ini diunggah ulang.');
      const m = actor.membership;
      const allowed =
        p.kind === 'BUKTI_TERIMA'
          ? aud === 'CP' && !!m && (m.role === 'PRIMARY' || m.permissions.includes('KELOLA_PENERIMAAN'))
          : (aud === 'DONOR' || aud === 'ADMIN') && p.owner_account_id === actor.accountId;
      if (!allowed) throw new AppError('PERMISSION_REQUIRED', p.kind === 'BUKTI_TERIMA' ? 'Perlu izin KELOLA_PENERIMAAN di organisasi penerima.' : 'Hanya pengunggah bukti kirim yang dapat menggantinya.');
      if (newFileId === oldFileId) throw new AppError('VALIDATION_ERROR', 'Berkas pengganti harus berbeda.', [{ field: 'newFileId', message: 'sama dengan bukti lama' }]);
      await this.files.assertAttachable(tx, actor.accountId, [newFileId], p.kind);
      const now = this.clock.now();
      await tx.insertInto('shipment_proofs').values({ shipment_id: id, file_id: newFileId, kind: p.kind }).execute();
      await tx.updateTable('files').set({ subject_type: 'PENGIRIMAN', subject_id: id }).where('id', '=', newFileId).execute();
      await tx.updateTable('shipment_proofs').set({ replaced_by_file_id: newFileId, replaced_at: now }).where('shipment_id', '=', id).where('file_id', '=', oldFileId).execute();
      await this.audit.record(tx, { actor: this.who(actor), action: 'PROOF_REPLACED', objectType: 'SHIPMENT', objectId: c.id, reasonCode: p.kind, requestId });
      return { id: c.id, oldFileId, newFileId, kind: p.kind, replacedAt: now };
    });
  }

  async reuploadRequest(actor: Actor, id: string, fileId: string, reason: string, requestId: string) {
    return this.database.transaction(async (tx) => {
      const c = await this.ctx(tx, id);
      const f = await tx.selectFrom('shipment_proofs').innerJoin('files', 'files.id', 'shipment_proofs.file_id').select(['files.owner_account_id', 'shipment_proofs.kind', 'shipment_proofs.replaced_by_file_id']).where('shipment_id', '=', id).where('file_id', '=', fileId).forUpdate().executeTakeFirst();
      if (!f) throw notFound('Bukti');
      if (f.replaced_by_file_id) throw new AppError('TRANSITION_NOT_ALLOWED', 'Bukti ini sudah diganti; periksa bukti penggantinya.');
      await tx.updateTable('shipment_proofs').set({ reupload_requested_at: this.clock.now(), reupload_reason: reason }).where('shipment_id', '=', id).where('file_id', '=', fileId).execute();
      await this.audit.record(tx, { actor: this.who(actor), action: 'PROOF_REUPLOAD_REQUESTED', objectType: 'SHIPMENT', objectId: c.id, reasonCode: f.kind, requestId, change: { freeText: { reason } } });
      await this.outbox.emit(tx, 'PROOF_REUPLOAD_REQUESTED', 'SHIPMENT', c.id, [{ accountId: f.owner_account_id, title: 'Mohon unggah ulang bukti', body: reason, linkType: 'SHIPMENT', linkId: c.id, whatsapp: true }]);
      return { id: c.id, fileId, requested: true };
    });
  }
}
