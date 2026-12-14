import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Min } from 'class-validator';
import { ApiDoc } from '../../common/decorators/api-doc.decorator';
import { Auth, CurrentActor, RequestId } from '../../common/decorators/auth.decorator';
import type { Actor } from '../../common/request-context';
import type { AppealType } from '../../database/db.types';
import { ShipmentsModule } from '../shipments/shipments.module';
import { AppealsService } from './appeals.service';
import { ABUSE_SUBJECTS, ReportsService } from './reports.service';

const APPEAL_TYPES = ['PENOLAKAN_DONATUR', 'PENOLAKAN_ORGANISASI', 'PENOLAKAN_CP', 'PENOLAKAN_PENGAJUAN', 'PENOLAKAN_HIBAH', 'KEBUTUHAN_MENDESAK', 'KENDALA_PENYALURAN'] as const;

export class CreateAppealDto {
  @ApiProperty({ enum: APPEAL_TYPES }) @IsIn(APPEAL_TYPES as unknown as string[]) type: AppealType;
  @ApiPropertyOptional({ description: 'Wajib untuk jenis PENOLAKAN_* (id keputusan verifikasi DITOLAK)' }) @IsOptional() @IsUUID() decisionId?: string;
  @ApiPropertyOptional({ description: 'Wajib untuk KENDALA_PENYALURAN' }) @IsOptional() @IsUUID() shipmentId?: string;
  @ApiProperty({ example: 'Dokumen akta sudah kami perbarui; mohon ditinjau kembali karena posko masih aktif melayani warga.' }) @IsString() @Length(20, 1000) body: string;
}

export class AppealDecisionDto {
  @ApiProperty({ enum: ['DITERIMA', 'DITOLAK'] }) @IsIn(['DITERIMA', 'DITOLAK']) decision: 'DITERIMA' | 'DITOLAK';
  @ApiProperty({ example: 'Dokumen baru valid dan sesuai lokasi.' }) @IsString() @Length(10, 500) reason: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) version?: number;
}

export class AppealQueueQuery {
  @ApiPropertyOptional({ enum: ['DIAJUKAN', 'DITINJAU', 'DITERIMA', 'DITOLAK'], description: 'Default: DIAJUKAN + DITINJAU' }) @IsOptional() @IsIn(['DIAJUKAN', 'DITINJAU', 'DITERIMA', 'DITOLAK']) status?: 'DIAJUKAN' | 'DITINJAU' | 'DITERIMA' | 'DITOLAK';
}

export class CreateReportDto {
  @ApiProperty({ enum: ['KENDALA', 'PENYALAHGUNAAN'], description: 'SELISIH_ONGKIR dibuat otomatis oleh sistem (FR-134)' }) @IsIn(['KENDALA', 'PENYALAHGUNAAN']) type: 'KENDALA' | 'PENYALAHGUNAAN';
  @ApiProperty({ enum: ABUSE_SUBJECTS }) @IsIn(ABUSE_SUBJECTS as unknown as string[]) subjectType: (typeof ABUSE_SUBJECTS)[number];
  @ApiProperty() @IsUUID() subjectId: string;
  @ApiProperty({ example: 'Paket sudah 3 hari berstatus dikirim tetapi belum sampai ke posko.' }) @IsString() @Length(20, 1000) body: string;
}

export class ResolveReportDto {
  @ApiProperty({ example: 'DITINDAKLANJUTI' }) @Matches(/^[A-Z0-9_]{2,40}$/) resolutionCode: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(5, 500) note?: string;
  @ApiPropertyOptional({ enum: ['DITERIMA', 'GAGAL'], description: 'Wajib untuk KENDALA: DITERIMA (T-SHP-13, dengan qty & bukti CP) atau GAGAL (T-SHP-12)' }) @IsOptional() @IsIn(['DITERIMA', 'GAGAL']) outcome?: 'DITERIMA' | 'GAGAL';
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) qtyReceived?: number;
  @ApiPropertyOptional({ type: [String], description: 'Berkas BUKTI_TERIMA yang diunggah CP penerima' }) @IsOptional() @IsArray() @ArrayMaxSize(5) @IsUUID('all', { each: true }) proofFileIds?: string[];
  @ApiPropertyOptional({ description: 'Untuk GAGAL: hibah masih tersedia (kembali TERVERIFIKASI) atau tidak (TIDAK_TERSEDIA). Default true.' }) @IsOptional() @IsBoolean() itemStillAvailable?: boolean;
}

export class ReportQueueQuery {
  @ApiPropertyOptional({ enum: ['TERBUKA', 'SELESAI'] }) @IsOptional() @IsIn(['TERBUKA', 'SELESAI']) status?: 'TERBUKA' | 'SELESAI';
}

const ID = '0193b7c2-0000-7000-8000-0000000000c1';
const APPEAL_EX = { id: ID, type: 'PENOLAKAN_ORGANISASI', status: 'DIAJUKAN', subjectType: 'ORGANISASI', subjectId: ID, decisionId: ID, awaitingReviewer: false, createdAt: '2026-12-14T08:00:00.000Z', version: 1 };

@ApiTags('11 Banding & Laporan')
@Controller()
export class AppealsController {
  constructor(
    private readonly appeals: AppealsService,
    private readonly reports: ReportsService,
  ) {}

  @Post('appeals')
  @HttpCode(201)
  @Auth()
  @ApiDoc({
    summary: 'Ajukan banding (satu per keputusan, ≤ 30 hari)',
    description: 'Hak per jenis: PENOLAKAN_DONATUR/HIBAH → Donatur pemilik; PENOLAKAN_ORGANISASI → CP Utama; PENOLAKAN_CP → CP itu sendiri atau CP Utama; PENOLAKAN_PENGAJUAN & KEBUTUHAN_MENDESAK → cp:KELOLA_PENGAJUAN; KENDALA_PENYALURAN → CP penerima (KELOLA_PENERIMAAN) atau Donatur pemilik. Bila tidak ada Admin selain pemutus awal, `awaitingReviewer: true` (SLA dijeda, FR-074).',
    access: 'donatur / cp (lihat deskripsi)', status: 201, idempotent: true, requirements: ['FR-050', 'FR-014', 'FR-074', 'T-APL-01'], example: APPEAL_EX,
    errors: ['APPEAL_EXISTS', 'DEADLINE_PASSED', 'DUPLICATE', 'NOT_FOUND', 'PERMISSION_REQUIRED', 'BUSINESS_RULE_VIOLATION', 'FORBIDDEN'],
  })
  createAppeal(@CurrentActor() actor: Actor, @Body() dto: CreateAppealDto, @RequestId() rid: string) {
    return this.appeals.create(actor, dto, rid);
  }

  @Get('appeals')
  @Auth()
  @ApiDoc({ summary: 'Banding yang saya ajukan', access: 'akun', requirements: ['FR-050'], example: [APPEAL_EX] })
  myAppeals(@CurrentActor() actor: Actor) {
    return this.appeals.mine(actor);
  }

  @Get('admin/appeals')
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Antrean banding (terlama dulu)', access: 'admin', requirements: ['FR-025', 'FR-074'], example: [{ ...APPEAL_EX, reviewerAdminId: null }] })
  appealQueue(@Query() q: AppealQueueQuery) {
    return this.appeals.queue(q.status);
  }

  @Post('admin/appeals/:id/claim')
  @HttpCode(200)
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Ambil banding untuk ditinjau', description: 'Ditolak bila Admin adalah pemutus keputusan awal (BR-16) atau terkait objek (BR-29).', access: 'admin, bukan pemutus awal, +BR-29', idempotent: true, requirements: ['T-APL-02', 'BR-16', 'BR-29'], example: { id: ID, status: 'DITINJAU', reviewerAdminId: ID, version: 2 }, errors: ['CONFLICT_OF_INTEREST', 'ALREADY_DECIDED', 'TRANSITION_NOT_ALLOWED', 'NOT_FOUND'] })
  claim(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @RequestId() rid: string) {
    return this.appeals.claim(actor, id, rid);
  }

  @Post('admin/appeals/:id/decision')
  @HttpCode(200)
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Putus banding', description: 'DITERIMA menjalankan efek dalam transaksi yang sama: T-DON-06 / T-ORG-06 / T-CP-08 (→ MENUNGGU_VERIFIKASI), T-REQ-09 / T-ITM-11 (→ DIAJUKAN), atau pengecualian kuota satu pengajuan (KEBUTUHAN_MENDESAK, dipakai otomatis saat POST /aid-requests). KENDALA_PENYALURAN tanpa efek otomatis.', access: 'admin peninjau', idempotent: true, requirements: ['T-APL-03', 'FR-014'], example: { id: ID, status: 'DITERIMA', decidedAt: '2026-12-15T08:00:00.000Z', effect: { transition: 'T-ORG-06', subjectStatus: 'MENUNGGU_VERIFIKASI' } }, errors: ['ALREADY_DECIDED', 'TRANSITION_NOT_ALLOWED', 'FORBIDDEN', 'VERSION_CONFLICT', 'NOT_FOUND'] })
  decide(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AppealDecisionDto, @RequestId() rid: string) {
    return this.appeals.decide(actor, id, dto.decision, dto.reason, dto.version, rid);
  }

  @Post('reports')
  @HttpCode(201)
  @Auth()
  @ApiDoc({ summary: 'Laporkan kendala pengiriman atau penyalahgunaan', description: 'KENDALA: hanya CP penerima (KELOLA_PENERIMAAN) saat pengiriman DIKIRIM; satu laporan terbuka per pengiriman; menahan pengingat konfirmasi. PENYALAHGUNAAN: akun mana pun atas subjek yang ada.', access: 'akun (kendala: cp:KELOLA_PENERIMAAN)', status: 201, idempotent: true, requirements: ['FR-049', 'FR-051', 'T-RPT-01'], example: { id: ID, type: 'KENDALA', status: 'TERBUKA', subjectType: 'PENGIRIMAN', subjectId: ID, createdAt: '2026-12-14T08:00:00.000Z', holdsReceiptReminder: true }, errors: ['DUPLICATE', 'TRANSITION_NOT_ALLOWED', 'PERMISSION_REQUIRED', 'NOT_FOUND', 'FORBIDDEN'] })
  createReport(@CurrentActor() actor: Actor, @Body() dto: CreateReportDto, @RequestId() rid: string) {
    return this.reports.create(actor, dto, rid);
  }

  @Get('admin/reports')
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Antrean laporan (default TERBUKA, terlama dulu)', access: 'admin', requirements: ['FR-049', 'FR-051', 'FR-134'], example: [{ id: ID, type: 'SELISIH_ONGKIR', subjectType: 'PENGIRIMAN', subjectId: ID, status: 'TERBUKA', amountReported: 5000, resolutionCode: null, resolvedAt: null, createdAt: '2026-12-14T08:00:00.000Z' }] })
  reportQueue(@Query() q: ReportQueueQuery) {
    return this.reports.queue(q.status);
  }

  @Post('admin/reports/:id/resolve')
  @HttpCode(200)
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Tindak lanjuti laporan', description: 'KENDALA wajib `outcome`: DITERIMA (T-SHP-13; `qtyReceived` + `proofFileIds` BUKTI_TERIMA yang diunggah CP penerima) atau GAGAL (T-SHP-12; `itemStillAvailable`). Efek pengiriman dan penutupan laporan dalam satu transaksi.', access: 'admin, +BR-29', idempotent: true, requirements: ['FR-049', 'FR-051', 'T-RPT-01', 'T-SHP-12', 'T-SHP-13'], example: { id: ID, status: 'SELESAI', resolutionCode: 'DITERIMA_DENGAN_BUKTI', resolvedAt: '2026-12-15T08:00:00.000Z', shipment: { id: ID, status: 'DITERIMA', qtyReceived: 20 } }, errors: ['ALREADY_DECIDED', 'EVIDENCE_REQUIRED', 'TRANSITION_NOT_ALLOWED', 'CONFLICT_OF_INTEREST', 'NOT_FOUND'] })
  resolve(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ResolveReportDto, @RequestId() rid: string) {
    return this.reports.resolve(actor, id, dto, rid);
  }
}

@Module({ imports: [ShipmentsModule], controllers: [AppealsController], providers: [AppealsService, ReportsService], exports: [AppealsService] })
export class AppealsModule {}
