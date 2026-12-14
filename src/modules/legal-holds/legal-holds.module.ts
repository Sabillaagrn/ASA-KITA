import { Body, Controller, Get, HttpCode, Injectable, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Min } from 'class-validator';
import { sql } from 'kysely';
import { ApiDoc } from '../../common/decorators/api-doc.decorator';
import { Auth, CurrentActor, RequestId } from '../../common/decorators/auth.decorator';
import { AppError, notFound } from '../../common/errors/app-error';
import type { Actor } from '../../common/request-context';
import { assertVersion } from '../../common/utils/guards';
import { DatabaseService, Db, Tx } from '../../database/database.service';
import type { LegalHoldSubject } from '../../database/db.types';
import { Clock, DAY } from '../../infrastructure/clock/clock';
import { AuditService, auditActorOf } from '../audit/audit.service';
import { TransitionsService } from '../platform/transitions.service';

const SUBJECTS = ['AKUN', 'ORGANISASI', 'PENGAJUAN', 'HIBAH', 'PENGIRIMAN'] as const;
const SUBJECT_TABLE: Record<LegalHoldSubject, 'accounts' | 'organizations' | 'aid_requests' | 'donations' | 'shipments'> = {
  AKUN: 'accounts', ORGANISASI: 'organizations', PENGAJUAN: 'aid_requests', HIBAH: 'donations', PENGIRIMAN: 'shipments',
};
export const MAX_REVIEW_DAYS = 90;

export class PlaceLegalHoldDto {
  @ApiProperty({ enum: SUBJECTS }) @IsIn(SUBJECTS as unknown as string[]) subjectType: LegalHoldSubject;
  @ApiProperty() @IsUUID() subjectId: string;
  @ApiProperty({ example: 'PERMINTAAN_APARAT' }) @Matches(/^[A-Z0-9_]{2,40}$/) reasonCode: string;
  @ApiProperty({ example: 'Surat permintaan penyidik No. 12/XII/2026 terkait dugaan penyalahgunaan bantuan.' }) @IsString() @Length(10, 1000) reasonText: string;
  @ApiProperty({ example: '2027-02-01', description: `Tanggal tinjau, paling lambat ${MAX_REVIEW_DAYS} hari dari hari ini` }) @IsDateString() reviewBy: string;
}

export class ReleaseLegalHoldDto {
  @ApiProperty({ example: 'Perkara selesai, tidak ada kebutuhan penahanan lagi.' }) @IsString() @Length(10, 1000) reason: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) version?: number;
}

export class LegalHoldListQuery {
  @ApiPropertyOptional({ enum: ['AKTIF', 'DICABUT'] }) @IsOptional() @IsIn(['AKTIF', 'DICABUT']) status?: 'AKTIF' | 'DICABUT';
}

/** Legal hold (FR-128, BR-28): data di bawah hold tidak terhapus oleh retensi maupun penghapusan akun. */
@Injectable()
export class LegalHoldsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly transitions: TransitionsService,
  ) {}

  private get db(): Db {
    return this.database.db;
  }

  private today(): string {
    return this.clock.now().toISOString().slice(0, 10);
  }

  async place(actor: Actor, dto: PlaceLegalHoldDto, requestId: string) {
    const reviewBy = dto.reviewBy.slice(0, 10);
    const maxDate = new Date(Date.parse(this.today()) + MAX_REVIEW_DAYS * DAY).toISOString().slice(0, 10);
    if (reviewBy <= this.today() || reviewBy > maxDate) throw new AppError('VALIDATION_ERROR', `Tanggal tinjau harus setelah hari ini dan paling lambat ${maxDate}.`, [{ field: 'reviewBy', message: `≤ ${MAX_REVIEW_DAYS} hari` }]);
    return this.database.transaction(async (tx) => {
      await this.assertSubjectExists(tx, dto.subjectType, dto.subjectId);
      const reason = await this.audit.writeChange(tx, 'LEGAL_HOLD', dto.subjectId, { freeText: { reason: dto.reasonText } });
      const row = await tx
        .insertInto('legal_holds')
        .values({ subject_type: dto.subjectType, subject_id: dto.subjectId, reason_code: dto.reasonCode, reason_ref: reason.id, placed_by: actor.accountId, placed_at: this.clock.now(), review_by: reviewBy })
        .returning(['id', 'status', 'placed_at', 'review_by', 'version'])
        .executeTakeFirstOrThrow();
      await this.transitions.record(tx, { objectType: 'LEGAL_HOLD', objectId: row.id, from: null, to: 'AKTIF', code: 'LH-01', action: 'LEGAL_HOLD_PLACED', actor: auditActorOf(actor), reasonCode: dto.reasonCode, requestId });
      return this.view({ ...row, subject_type: dto.subjectType, subject_id: dto.subjectId, reason_code: dto.reasonCode, released_at: null });
    });
  }

  async release(actor: Actor, id: string, reason: string, version: number | undefined, requestId: string) {
    return this.database.transaction(async (tx) => {
      const h = await tx.selectFrom('legal_holds').selectAll().where('id', '=', id).forUpdate().executeTakeFirst();
      if (!h) throw notFound('Legal hold');
      assertVersion(h.version, version);
      if (h.status !== 'AKTIF') throw new AppError('ALREADY_DECIDED', 'Legal hold sudah dicabut.');
      const now = this.clock.now();
      const row = await tx.updateTable('legal_holds').set({ status: 'DICABUT', released_by: actor.accountId, released_at: now, version: sql`version + 1` }).where('id', '=', id).returningAll().executeTakeFirstOrThrow();
      await this.transitions.record(tx, { objectType: 'LEGAL_HOLD', objectId: id, from: 'AKTIF', to: 'DICABUT', code: 'LH-02', action: 'LEGAL_HOLD_RELEASED', actor: auditActorOf(actor), requestId, change: { freeText: { reason } } });
      return this.view(row);
    });
  }

  async list(status?: 'AKTIF' | 'DICABUT') {
    let q = this.db.selectFrom('legal_holds').select(['id', 'subject_type', 'subject_id', 'reason_code', 'status', 'placed_at', 'review_by', 'released_at', 'version']);
    if (status) q = q.where('status', '=', status);
    const rows = await q.orderBy('review_by').orderBy('id').limit(200).execute();
    return rows.map((r) => this.view(r));
  }

  private view(r: { id: string; subject_type: LegalHoldSubject; subject_id: string; reason_code: string; status: string; placed_at: Date; review_by: Date | string; released_at: Date | null; version: number }) {
    const reviewBy = typeof r.review_by === 'string' ? r.review_by.slice(0, 10) : r.review_by.toISOString().slice(0, 10);
    return { id: r.id, subjectType: r.subject_type, subjectId: r.subject_id, reasonCode: r.reason_code, status: r.status, placedAt: r.placed_at, reviewBy, reviewOverdue: r.status === 'AKTIF' && reviewBy < this.today(), releasedAt: r.released_at, version: r.version };
  }

  private async assertSubjectExists(tx: Tx, type: LegalHoldSubject, id: string) {
    const table = SUBJECT_TABLE[type];
    const found = await tx.selectFrom(table).select('id').where('id', '=', id).executeTakeFirst();
    if (!found) throw notFound('Subjek');
  }
}

/** Dipakai job retensi & penghapusan akun: apakah subjek sedang ditahan. */
export async function hasActiveHold(db: Db | Tx, type: LegalHoldSubject, id: string): Promise<boolean> {
  const r = await db.selectFrom('legal_holds').select('id').where('subject_type', '=', type).where('subject_id', '=', id).where('status', '=', 'AKTIF').limit(1).executeTakeFirst();
  return !!r;
}

const EX = { id: '0193b7c2-0000-7000-8000-0000000000d1', subjectType: 'ORGANISASI', subjectId: '0193b7c2-0000-7000-8000-0000000000b1', reasonCode: 'PERMINTAAN_APARAT', status: 'AKTIF', placedAt: '2026-12-14T08:00:00.000Z', reviewBy: '2027-02-01', reviewOverdue: false, releasedAt: null, version: 1 };

@ApiTags('13 Audit & Privasi (Admin)')
@Controller('admin/legal-holds')
export class LegalHoldsController {
  constructor(private readonly svc: LegalHoldsService) {}

  @Get()
  @Auth({ role: 'ADMIN', adminPermission: 'LEGAL_HOLD' })
  @ApiDoc({ summary: 'Daftar legal hold (urut tanggal tinjau); `reviewOverdue` menandai yang melewati tanggal tinjau', access: 'admin:LEGAL_HOLD', requirements: ['FR-128'], example: [EX], errors: ['PERMISSION_REQUIRED'] })
  list(@Query() q: LegalHoldListQuery) {
    return this.svc.list(q.status);
  }

  @Post()
  @HttpCode(201)
  @Auth({ role: 'ADMIN', adminPermission: 'LEGAL_HOLD', freshStepUp: true })
  @ApiDoc({ summary: 'Tempatkan legal hold pada subjek', description: `Alasan wajib (disimpan di change_history). \`reviewBy\` ≤ ${MAX_REVIEW_DAYS} hari (juga dijaga constraint DB legal_holds_review_window).`, access: 'admin:LEGAL_HOLD + step-up', status: 201, idempotent: true, requirements: ['FR-128', 'BR-28'], example: EX, errors: ['PERMISSION_REQUIRED', 'STEP_UP_REQUIRED', 'NOT_FOUND'] })
  place(@CurrentActor() actor: Actor, @Body() dto: PlaceLegalHoldDto, @RequestId() rid: string) {
    return this.svc.place(actor, dto, rid);
  }

  @Post(':id/release')
  @HttpCode(200)
  @Auth({ role: 'ADMIN', adminPermission: 'LEGAL_HOLD', freshStepUp: true })
  @ApiDoc({ summary: 'Cabut legal hold', access: 'admin:LEGAL_HOLD + step-up', idempotent: true, requirements: ['FR-128'], example: { ...EX, status: 'DICABUT', releasedAt: '2026-12-20T08:00:00.000Z', version: 2 }, errors: ['PERMISSION_REQUIRED', 'STEP_UP_REQUIRED', 'NOT_FOUND', 'ALREADY_DECIDED', 'VERSION_CONFLICT'] })
  release(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReleaseLegalHoldDto, @RequestId() rid: string) {
    return this.svc.release(actor, id, dto.reason, dto.version, rid);
  }
}

@Module({ controllers: [LegalHoldsController], providers: [LegalHoldsService], exports: [LegalHoldsService] })
export class LegalHoldsModule {}
