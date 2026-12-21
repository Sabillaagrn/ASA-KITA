import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, IsUUID, Length, Matches, Min, ValidateNested } from 'class-validator';

export class CandidateRunDto {
  @ApiPropertyOptional({ description: 'Isi salah satu: donationId (arah UNTUK_HIBAH) atau aidRequestId (UNTUK_PENGAJUAN)' }) @IsOptional() @IsUUID() donationId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() aidRequestId?: string;
}

export class MatchChecklistItem {
  @ApiProperty({ example: 'CK-MAT-01' }) @Matches(/^CK-MAT-\d{2}$/) itemCode: string;
  @ApiProperty({ enum: ['LOLOS', 'GAGAL', 'TIDAK_BERLAKU'] }) @IsIn(['LOLOS', 'GAGAL', 'TIDAK_BERLAKU']) result: 'LOLOS' | 'GAGAL' | 'TIDAK_BERLAKU';
}

export class CreateMatchDto {
  @ApiProperty() @IsUUID() candidateRunId: string;
  @ApiProperty() @IsUUID() donationId: string;
  @ApiProperty() @IsUUID() aidRequestId: string;
  @ApiPropertyOptional({ description: 'Wajib bila peringkat ≠ 1 (CK-MAT-05)' }) @IsOptional() @IsString() @Length(10, 500) selectionReason?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) donationVersion?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) aidRequestVersion?: number;
  @ApiProperty({ type: [MatchChecklistItem] }) @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => MatchChecklistItem) checklist: MatchChecklistItem[];
}

export const MATCH_STATUSES = ['DICOCOKKAN', 'DISETUJUI_DONATUR', 'DITOLAK_DONATUR', 'KEDALUWARSA', 'DIBATALKAN', 'TUNTAS'] as const;

export class AdminMatchesQuery {
  @ApiPropertyOptional({ enum: MATCH_STATUSES, default: 'DICOCOKKAN' }) @IsOptional() @IsIn(MATCH_STATUSES as unknown as string[])
  status?: string;
}

export class ReasonTextDto {
  @ApiProperty({ example: 'Organisasi melaporkan kebutuhan sudah terpenuhi pihak lain.' }) @IsString() @Length(5, 500) reason: string;
}

export class ApproveMatchDto {
  @ApiProperty({ enum: ['METODE_1', 'METODE_2'] }) @IsIn(['METODE_1', 'METODE_2']) deliveryMethod: 'METODE_1' | 'METODE_2';
  @ApiPropertyOptional({ description: 'Wajib true bila Donatur anonim memilih METODE_1' }) @IsOptional() @IsBoolean() acknowledgedAnonymityWarning?: boolean;
}

export class RejectMatchDto {
  @ApiProperty({ enum: ['BARANG_TIDAK_TERSEDIA', 'JARAK_TERLALU_JAUH', 'WAKTU_TIDAK_SESUAI', 'ONGKIR_ATAU_PENGIRIMAN', 'LAINNYA'] })
  @IsIn(['BARANG_TIDAK_TERSEDIA', 'JARAK_TERLALU_JAUH', 'WAKTU_TIDAK_SESUAI', 'ONGKIR_ATAU_PENGIRIMAN', 'LAINNYA'])
  reasonCode: 'BARANG_TIDAK_TERSEDIA' | 'JARAK_TERLALU_JAUH' | 'WAKTU_TIDAK_SESUAI' | 'ONGKIR_ATAU_PENGIRIMAN' | 'LAINNYA';
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(5, 300) reasonText?: string;
}

export class ScoreReplayDto {
  @ApiProperty() @IsUUID() scoreSnapshotId: string;
}

export class CreateConfigDto {
  @ApiProperty({ description: 'Parameter yang diubah (digabung dengan versi aktif). Bobot wajib berjumlah tepat 1.00.', example: { weights: { U: '0.35', K: '0.25', L: '0.20', P: '0.20' }, radiusKm: { BARANG: '25', MAKANAN: '10' } } })
  @IsObject()
  params: Record<string, unknown>;
  @ApiProperty({ example: 'Perluas radius makanan sesuai evaluasi minggu 1.' }) @IsString() @Length(5, 500) reason: string;
}
