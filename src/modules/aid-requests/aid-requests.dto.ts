import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, Equals, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { PageQuery } from '../../common/pagination/pagination';

export const URGENCIES = ['MENDESAK', 'MINGGU_INI', 'REGULER'] as const;

export class AidRequestDraftDto {
  @ApiProperty({ example: 'BRG-SELIMUT' }) @IsString() @Length(2, 40)
  catalogItemId: string;
  @ApiProperty({ example: 40 }) @IsInt() @Min(1) @Max(100000)
  qtyRequested: number;
  @ApiProperty({ example: 40, description: 'Jumlah penerima manfaat (n)' }) @IsInt() @Min(1) @Max(100000)
  beneficiaries: number;
  @ApiProperty({ example: 25, description: 'Jumlah penerima rentan (r), 0..n' }) @IsInt() @Min(0)
  vulnerableCount: number;
  @ApiProperty({ enum: URGENCIES }) @IsIn(URGENCIES as unknown as string[])
  urgency: (typeof URGENCIES)[number];
  @ApiProperty({ example: 'Warga terdampak banjir membutuhkan selimut untuk malam hari, banyak lansia dan balita.' }) @IsString() @Length(20, 500)
  reasonText: string;
}

export class CreateAidRequestDto extends AidRequestDraftDto {
  @ApiProperty({ description: 'Pernyataan kejujuran (wajib true)' }) @IsBoolean() @Equals(true)
  honestyDeclared: boolean;
  @ApiPropertyOptional({ type: [String], description: '≤ 3 berkas DOK_PENGAJUAN milik pemanggil' }) @IsOptional() @IsArray() @ArrayMaxSize(3) @IsUUID('all', { each: true })
  attachmentFileIds?: string[];
}

export class ReviseAidRequestDto extends CreateAidRequestDto {
  @ApiProperty() @IsInt() @Min(1)
  version: number;
}

export class CancelAidRequestDto {
  @ApiProperty({ example: 'KEBUTUHAN_TERPENUHI_PIHAK_LAIN' }) @IsString() @Length(2, 40)
  reasonCode: string;
}

export class ListAidRequestsQuery extends PageQuery {
  @ApiPropertyOptional({ enum: ['DIAJUKAN', 'PERLU_REVISI', 'TERVERIFIKASI', 'DALAM_PROSES', 'TERPENUHI', 'DITOLAK', 'DIBATALKAN'] })
  @IsOptional()
  @IsIn(['DIAJUKAN', 'PERLU_REVISI', 'TERVERIFIKASI', 'DALAM_PROSES', 'TERPENUHI', 'DITOLAK', 'DIBATALKAN'])
  status?: string;
}
