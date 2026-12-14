import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, MaxLength, Min, ValidateNested } from 'class-validator';
import { QUEUE_TYPES } from './verification.service';

export class QueueTypeParam {
  @ApiProperty({ enum: QUEUE_TYPES, description: 'Tidak peka huruf besar/kecil (mis. organisasi = ORGANISASI)' })
  @Transform(({ value }) => (typeof value === 'string' ? value.toUpperCase() : value))
  @IsIn(QUEUE_TYPES as unknown as string[])
  type: (typeof QUEUE_TYPES)[number];
}

export class SubjectParam extends QueueTypeParam {
  @ApiProperty() @IsUUID()
  id: string;
}

export class ChecklistItemDto {
  @ApiProperty({ example: 'CK-DON-01' }) @IsString() @Matches(/^CK-[A-Z]{2,3}-\d{2}$/)
  itemCode: string;
  @ApiProperty({ enum: ['LOLOS', 'GAGAL', 'TIDAK_BERLAKU'] }) @IsIn(['LOLOS', 'GAGAL', 'TIDAK_BERLAKU'])
  result: 'LOLOS' | 'GAGAL' | 'TIDAK_BERLAKU';
  @ApiPropertyOptional({ description: 'Catatan bebas (disimpan terpisah di change_history, dapat diredaksi)' }) @IsOptional() @IsString() @MaxLength(500)
  note?: string;
}

export class ChecklistDto {
  @ApiProperty({ type: [ChecklistItemDto] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => ChecklistItemDto)
  items: ChecklistItemDto[];
}

export class DecisionDto {
  @ApiProperty({ enum: ['TERVERIFIKASI', 'PERLU_REVISI', 'DITOLAK'] }) @IsIn(['TERVERIFIKASI', 'PERLU_REVISI', 'DITOLAK'])
  decision: 'TERVERIFIKASI' | 'PERLU_REVISI' | 'DITOLAK';
  @ApiPropertyOptional({ example: 'DOKUMEN_TIDAK_TERBACA', description: 'Wajib bila bukan TERVERIFIKASI' }) @IsOptional() @IsString() @Length(2, 40)
  reasonCode?: string;
  @ApiPropertyOptional({ example: 'Foto dokumen buram, mohon unggah ulang.' }) @IsOptional() @IsString() @Length(5, 500)
  reasonText?: string;
  @ApiPropertyOptional({ description: 'Versi subjek yang dilihat Admin' }) @IsOptional() @IsInt() @Min(1)
  version?: number;
}

export class KtpRequestDto {
  @ApiProperty({ enum: ['a', 'b', 'c', 'd'], description: 'Indikator pemicu CK-DON-05 (SKPL §6.2)' }) @IsIn(['a', 'b', 'c', 'd'])
  indicator: 'a' | 'b' | 'c' | 'd';
}

export class CalibrationDto {
  @ApiPropertyOptional({ enum: ['MENDESAK', 'MINGGU_INI', 'REGULER'] }) @IsOptional() @IsIn(['MENDESAK', 'MINGGU_INI', 'REGULER'])
  urgencyVerified?: 'MENDESAK' | 'MINGGU_INI' | 'REGULER';
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0)
  vulnerableCountVerified?: number;
  @ApiProperty({ example: 'Hasil konfirmasi telepon: 12 lansia, bukan 20.' }) @IsString() @Length(5, 500)
  reason: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1)
  version?: number;
}

export class FlagDto {
  @ApiProperty({ enum: ['AKUN', 'DONATUR', 'HIBAH', 'ORGANISASI', 'PENGAJUAN', 'PENGIRIMAN'] }) @IsIn(['AKUN', 'DONATUR', 'HIBAH', 'ORGANISASI', 'PENGAJUAN', 'PENGIRIMAN'])
  subjectType: 'AKUN' | 'DONATUR' | 'HIBAH' | 'ORGANISASI' | 'PENGAJUAN' | 'PENGIRIMAN';
  @ApiProperty() @IsUUID()
  subjectId: string;
  @ApiProperty({ enum: ['DICURIGAI', 'ESKALASI', 'DITAHAN', 'BIAS'] }) @IsIn(['DICURIGAI', 'ESKALASI', 'DITAHAN', 'BIAS'])
  kind: 'DICURIGAI' | 'ESKALASI' | 'DITAHAN' | 'BIAS';
  @ApiProperty({ example: 'LAPORAN_WARGA' }) @IsString() @Length(2, 40)
  reasonCode: string;
}

export class SuspensionDto {
  @ApiProperty({ enum: ['DONATUR', 'ORGANISASI'] }) @IsIn(['DONATUR', 'ORGANISASI'])
  subjectType: 'DONATUR' | 'ORGANISASI';
  @ApiProperty() @IsUUID()
  subjectId: string;
  @ApiProperty({ example: 'Investigasi laporan penyalahgunaan bantuan.' }) @IsString() @Length(5, 500)
  reason: string;
}

export class FieldVisitDto {
  @ApiProperty() @IsUUID()
  organizationId: string;
  @ApiProperty({ example: 'Relawan Kecamatan Cibiru' }) @IsString() @Length(2, 120)
  executor: string;
  @ApiProperty({ example: '2026-12-13' }) @IsDateString()
  visitedOn: string;
  @ApiProperty({ enum: ['SESUAI', 'TIDAK_SESUAI', 'TIDAK_DAPAT_DIKUNJUNGI'] }) @IsIn(['SESUAI', 'TIDAK_SESUAI', 'TIDAK_DAPAT_DIKUNJUNGI'])
  result: 'SESUAI' | 'TIDAK_SESUAI' | 'TIDAK_DAPAT_DIKUNJUNGI';
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000)
  note?: string;
}
