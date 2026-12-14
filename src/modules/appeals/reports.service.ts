import { Injectable } from '@nestjs/common';
import { AppError, notFound } from '../../common/errors/app-error';
import type { Actor } from '../../common/request-context';
import { assertNoConflict } from '../../common/utils/guards';
import { DatabaseService, Db, Tx } from '../../database/database.service';
import { Clock } from '../../infrastructure/clock/clock';
import { AuditService, auditActorOf } from '../audit/audit.service';
import { OutboxService } from '../platform/outbox.service';
import { TransitionsService } from '../platform/transitions.service';
import { ShipmentsService } from '../shipments/shipments.service';

export const ABUSE_SUBJECTS = ['AKUN', 'DONATUR', 'ORGANISASI', 'PENGAJUAN', 'HIBAH', 'PENGIRIMAN'] as const;
type AbuseSubject = (typeof ABUSE_SUBJECTS)[number];

export interface CreateReportInput {
  type: 'KENDALA' | 'PENYALAHGUNAAN';
  subjectType: AbuseSubject;
  subjectId: string;
  body: string;
}

export interface ResolveReportInput {
  resolutionCode: string;
  note?: string;
  outcome?: 'DITERIMA' | 'GAGAL';
  qtyReceived?: number;
  proofFileIds?: string[];
  itemStillAvailable?: boolean;
}

/** Laporan kendala (FR-049), penyalahgunaan (FR-051), selisih ongkir (FR-134, dibuat sistem). T-RPT-01. */
@Injectable()
export class ReportsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly transitions: TransitionsService,
    private readonly outbox: OutboxService,
    private readonly shipments: ShipmentsService,
  ) {}

  private get db(): Db {
    return this.database.db;
  }

  private async shipmentOrg(db: Db | Tx, shipmentId: string) {
    return db
      .selectFrom('shipments')
      .innerJoin('matches', 'matches.id', 'shipments.match_id')
      .innerJoin('aid_requests', 'aid_requests.id', 'matches.aid_request_id')
      .innerJoin('donations', 'donations.id', 'matches.donation_id')
      .select(['shipments.id', 'shipments.status', 'aid_requests.organization_id', 'donations.donor_account_id'])
      .where('shipments.id', '=', shipmentId)
      .executeTakeFirst();
  }

  private async assertSubjectExists(db: Db | Tx, type: AbuseSubject, id: string) {
    const q = {
      AKUN: () => db.selectFrom('accounts').select('id').where('id', '=', id).where('status', '<>', 'DIHAPUS'),
      DONATUR: () => db.selectFrom('donor_profiles').select('account_id as id').where('account_id', '=', id),
      ORGANISASI: () => db.selectFrom('organizations').select('id').where('id', '=', id),
      PENGAJUAN: () => db.selectFrom('aid_requests').select('id').where('id', '=', id),
      HIBAH: () => db.selectFrom('donations').select('id').where('id', '=', id),
      PENGIRIMAN: () => db.selectFrom('shipments').select('id').where('id', '=', id),
    }[type];
    if (!(await q().executeTakeFirst())) throw notFound('Subjek laporan');
  }

  async create(actor: Actor, dto: CreateReportInput, requestId: string) {
    if (actor.accountType !== 'USER') throw new AppError('FORBIDDEN', 'Admin menindaklanjuti laporan, bukan membuatnya.');
    return this.database.transaction(async (tx) => {
      let role = auditActorOf(actor);
      if (dto.type === 'KENDALA') {
        // FR-049: hanya CP penerima ber-izin KELOLA_PENERIMAAN, saat pengiriman DIKIRIM.
        if (dto.subjectType !== 'PENGIRIMAN') throw new AppError('VALIDATION_ERROR', 'Laporan kendala harus atas pengiriman.', [{ field: 'subjectType', message: 'harus PENGIRIMAN' }]);
        const s = await this.shipmentOrg(tx, dto.subjectId);
        const m = actor.membership;
        if (!s || actor.activeRole !== 'CP' || m?.organizationId !== s.organization_id || m.status !== 'TERVERIFIKASI') throw notFound('Pengiriman');
        if (!(m.role === 'PRIMARY' || m.permissions.includes('KELOLA_PENERIMAAN'))) throw new AppError('PERMISSION_REQUIRED', undefined, { permission: 'KELOLA_PENERIMAAN' });
        if (s.status !== 'DIKIRIM') throw new AppError('TRANSITION_NOT_ALLOWED', 'Kendala hanya dapat dilaporkan saat pengiriman berstatus DIKIRIM.', { currentStatus: s.status, transition: 'T-RPT-01' });
        await tx.selectFrom('shipments').select('id').where('id', '=', s.id).forUpdate().execute();
        const open = await tx.selectFrom('reports').select('id').where('type', '=', 'KENDALA').where('subject_type', '=', 'PENGIRIMAN').where('subject_id', '=', s.id).where('status', '=', 'TERBUKA').executeTakeFirst();
        if (open) throw new AppError('DUPLICATE', 'Laporan kendala untuk pengiriman ini masih terbuka.', { reportId: open.id });
        role = { accountId: actor.accountId, role: m.role === 'PRIMARY' ? 'CP_UTAMA' : 'CP_OPERASIONAL' };
      } else {
        await this.assertSubjectExists(tx, dto.subjectType, dto.subjectId);
      }
      const body = await this.audit.writeChange(tx, 'REPORT', dto.subjectId, { freeText: { body: dto.body }, subjectAccountIds: [actor.accountId] });
      const row = await tx
        .insertInto('reports')
        .values({ type: dto.type, subject_type: dto.subjectType, subject_id: dto.subjectId, reporter_account_id: actor.accountId, body_ref: body.id })
        .returning(['id', 'status', 'created_at'])
        .executeTakeFirstOrThrow();
      await this.transitions.record(tx, { objectType: 'REPORT', objectId: row.id, from: null, to: 'TERBUKA', code: 'T-RPT-01', action: 'REPORT_OPENED', actor: role, reasonCode: dto.type, requestId });
      return { id: row.id, type: dto.type, status: row.status, subjectType: dto.subjectType, subjectId: dto.subjectId, createdAt: row.created_at, holdsReceiptReminder: dto.type === 'KENDALA' };
    });
  }

  async queue(status: 'TERBUKA' | 'SELESAI' = 'TERBUKA') {
    const rows = await this.db.selectFrom('reports').select(['id', 'type', 'subject_type', 'subject_id', 'status', 'amount_reported', 'resolution_code', 'resolved_at', 'created_at']).where('status', '=', status).orderBy('created_at').limit(200).execute();
    return rows.map((r) => ({ id: r.id, type: r.type, subjectType: r.subject_type, subjectId: r.subject_id, status: r.status, amountReported: r.amount_reported === null ? null : Number(r.amount_reported), resolutionCode: r.resolution_code, resolvedAt: r.resolved_at, createdAt: r.created_at }));
  }

  async resolve(actor: Actor, id: string, dto: ResolveReportInput, requestId: string) {
    const pre = await this.db.selectFrom('reports').select(['id', 'type', 'subject_type', 'subject_id', 'status']).where('id', '=', id).executeTakeFirst();
    if (!pre) throw notFound('Laporan');
    if (pre.type === 'KENDALA' && !dto.outcome) throw new AppError('VALIDATION_ERROR', 'Laporan kendala wajib diputus DITERIMA atau GAGAL.', [{ field: 'outcome', message: 'wajib untuk KENDALA' }]);
    if (pre.type !== 'KENDALA' && dto.outcome) throw new AppError('VALIDATION_ERROR', 'outcome hanya untuk laporan KENDALA.', [{ field: 'outcome', message: 'tidak berlaku' }]);
    if (dto.outcome === 'DITERIMA' && (dto.qtyReceived === undefined || !dto.proofFileIds?.length)) throw new AppError('EVIDENCE_REQUIRED', 'Jumlah diterima dan bukti terima dari CP wajib.', { missing: ['qtyReceived', 'proofFileIds'] });
    return this.database.transaction(async (tx) => {
      const who = auditActorOf(actor);
      const conflict: { type: string; id: string }[] = [{ type: pre.subject_type, id: pre.subject_id }];
      if (pre.subject_type === 'PENGIRIMAN') {
        const s = await this.shipmentOrg(tx, pre.subject_id);
        if (s) conflict.push({ type: 'ORGANISASI', id: s.organization_id }, { type: 'DONATUR', id: s.donor_account_id });
      }
      await assertNoConflict(tx, actor.accountId, conflict);
      // Efek pengiriman dulu (urutan kunci donations → … → shipments), lalu kunci laporan.
      let shipment: unknown = null;
      if (dto.outcome === 'GAGAL') shipment = await this.shipments.failTx(tx, who, pre.subject_id, dto.resolutionCode, dto.itemStillAvailable ?? true, requestId);
      if (dto.outcome === 'DITERIMA') shipment = await this.shipments.receiptFromReportTx(tx, who, pre.subject_id, dto.proofFileIds!, dto.qtyReceived!, requestId);
      const r = await tx.selectFrom('reports').select(['status', 'reporter_account_id']).where('id', '=', id).forUpdate().executeTakeFirstOrThrow();
      if (r.status !== 'TERBUKA') throw new AppError('ALREADY_DECIDED', 'Laporan sudah ditindaklanjuti.');
      const now = this.clock.now();
      await tx.updateTable('reports').set({ status: 'SELESAI', resolution_code: dto.resolutionCode, resolved_by: actor.accountId, resolved_at: now }).where('id', '=', id).execute();
      await this.transitions.record(tx, { objectType: 'REPORT', objectId: id, from: 'TERBUKA', to: 'SELESAI', code: 'T-RPT-01', action: 'REPORT_RESOLVED', actor: who, reasonCode: dto.resolutionCode, requestId, change: dto.note ? { freeText: { note: dto.note } } : undefined });
      if (r.reporter_account_id) await this.outbox.emit(tx, 'REPORT_RESOLVED', 'REPORT', id, [{ accountId: r.reporter_account_id, title: 'Laporan ditindaklanjuti', body: 'Laporan Anda sudah ditindaklanjuti Admin. Terima kasih.', linkType: 'REPORT', linkId: id }]);
      return { id, status: 'SELESAI', resolutionCode: dto.resolutionCode, resolvedAt: now, shipment };
    });
  }
}
