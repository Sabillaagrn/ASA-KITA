import { Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { ApiDoc } from '../../common/decorators/api-doc.decorator';
import { Auth, CurrentActor, RequestId } from '../../common/decorators/auth.decorator';
import type { Actor } from '../../common/request-context';
import { AuditAdminService } from './audit-admin.service';

export class AuditLogQueryDto {
  @ApiPropertyOptional({ example: 'SHIPMENT' }) @IsOptional() @IsString() @Length(2, 30) objectType?: string;
  @ApiPropertyOptional({ description: 'ID objek atau pseudonim objek orang' }) @IsOptional() @IsUUID() objectRef?: string;
  @ApiPropertyOptional({ example: 'FILE_ACCESSED' }) @IsOptional() @Matches(/^[A-Z0-9_]{2,50}$/) actionCode?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() from?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() to?: string;
  @ApiPropertyOptional({ description: 'Selesaikan pseudonim aktor ke nama (perlu LIHAT_RIWAYAT_PERUBAHAN; dicatat)' })
  @IsOptional() @Transform(({ value }) => value === true || value === 'true' || value === '1') @IsBoolean() resolveActors?: boolean;
  @ApiPropertyOptional({ description: 'id audit terakhir dari meta.pagination.nextCursor' }) @IsOptional() @IsString() cursor?: string;
  @ApiPropertyOptional({ minimum: 1, maximum: 50, default: 20 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number;
}

export const PURPOSE_CODES = ['VERIFIKASI', 'INVESTIGASI_LAPORAN', 'BANDING', 'PERMINTAAN_HUKUM', 'DUKUNGAN_PENGGUNA'] as const;

export class IdentityPurposeQuery {
  @ApiProperty({ enum: PURPOSE_CODES }) @IsIn(PURPOSE_CODES as unknown as string[]) purposeCode: string;
  @ApiProperty({ example: 'Investigasi laporan penyalahgunaan #123 atas hibah Donatur ini.' }) @IsString() @Length(10, 300) purposeText: string;
}

const PS = '0193b7c2-0000-7000-8000-00000000ab01';

@ApiTags('13 Audit & Privasi (Admin)')
@Controller('admin')
export class AuditAdminController {
  constructor(private readonly svc: AuditAdminService) {}

  @Get('audit-log')
  @Auth({ role: 'ADMIN' })
  @ApiDoc({
    summary: 'Audit log (pseudonim), terbaru dulu',
    description: 'Filter objek/aksi/waktu. Aktor ditampilkan sebagai pseudonim; `resolveActors=true` menampilkan nama akun yang masih ada, hanya bagi admin:LIHAT_RIWAYAT_PERUBAHAN, dan tindakan itu sendiri dicatat (AUDIT_ACTORS_RESOLVED).',
    access: 'admin', paginated: true, requirements: ['FR-073', 'BR-27'],
    example: [{ id: '1042', at: '2026-12-14T08:00:00.000Z', actor: { pseudonym: PS, role: 'ADMIN' }, actionCode: 'ORG_VERIFIED', objectType: 'ORGANIZATION', objectRef: '0193b7c2-0000-7000-8000-0000000000b1', oldStatus: 'MENUNGGU_VERIFIKASI', newStatus: 'TERVERIFIKASI', reasonCode: 'T-ORG-03', requestId: 'req-1', changeRef: null }],
    errors: ['PERMISSION_REQUIRED', 'STEP_UP_REQUIRED'],
  })
  list(@CurrentActor() actor: Actor, @Query() q: AuditLogQueryDto, @RequestId() rid: string) {
    return this.svc.list(actor, q, rid);
  }

  @Post('audit-integrity-checks')
  @HttpCode(200)
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Periksa integritas rantai hash audit sesuai permintaan', description: 'Menghitung ulang seluruh rantai SHA-256. Pembagian per segmen belum diterapkan: hasil dikembalikan sebagai satu segmen (partial).', access: 'admin', idempotent: true, implStatus: 'partial', requirements: ['FR-073'], example: { ok: true, checked: 1042, brokenAtId: null, startedAt: '2026-12-14T08:00:00.000Z', finishedAt: '2026-12-14T08:00:01.000Z', segments: [{ fromId: '1', toId: 'latest', ok: true }] } })
  integrity(@CurrentActor() actor: Actor, @RequestId() rid: string) {
    return this.svc.integrityCheck(actor, rid);
  }

  @Get('change-history/:id')
  @Auth({ role: 'ADMIN', adminPermission: 'LIHAT_RIWAYAT_PERUBAHAN' })
  @ApiDoc({ summary: 'Nilai lama/baru & alasan dari riwayat perubahan', description: 'Akses dicatat (CHANGE_HISTORY_VIEWED). Isi yang sudah diredaksi dikembalikan null dengan `redacted: true`.', access: 'admin:LIHAT_RIWAYAT_PERUBAHAN', requirements: ['FR-017', 'BR-27'], example: { id: PS, at: '2026-12-14T08:00:00.000Z', objectType: 'AID_REQUEST', objectId: PS, fieldChanges: [{ field: 'urgency', old: 'MENDESAK', new: 'MINGGU_INI' }], freeText: { reason: 'Hasil konfirmasi telepon.' }, redacted: false, redactedAt: null }, errors: ['PERMISSION_REQUIRED', 'NOT_FOUND'] })
  changeHistory(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @RequestId() rid: string) {
    return this.svc.changeHistory(actor, id, rid);
  }

  @Get('donors/:id/identity')
  @Auth({ role: 'ADMIN', adminPermission: 'AKSES_IDENTITAS_DONATUR', freshStepUp: true })
  @ApiDoc({ summary: 'Identitas Donatur (termasuk anonim) di luar tugas antrean', description: 'Wajib izin AKSES_IDENTITAS_DONATUR, step-up OTP ≤ 15 menit, `purposeCode` + `purposeText`. Setiap akses dicatat DONOR_IDENTITY_ACCESSED (tujuan di change_history). Ditolak bila Admin terkait Donatur (BR-29).', access: 'admin:AKSES_IDENTITAS_DONATUR + step-up, +BR-29', requirements: ['FR-136', 'A5', 'BR-29'], example: { accountId: PS, name: 'Budi Santoso', phone: '+6281234567890', districtId: 'DEV-CIBIRU', displayName: null, isAnonymous: true, verificationStatus: 'TERVERIFIKASI', accessedAt: '2026-12-14T08:00:00.000Z' }, errors: ['PERMISSION_REQUIRED', 'STEP_UP_REQUIRED', 'CONFLICT_OF_INTEREST', 'NOT_FOUND'] })
  donorIdentity(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Query() q: IdentityPurposeQuery, @RequestId() rid: string) {
    return this.svc.donorIdentity(actor, id, q.purposeCode, q.purposeText, rid);
  }
}

@Module({ controllers: [AuditAdminController], providers: [AuditAdminService] })
export class AuditAdminModule {}
