import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';

export const FILE_KINDS = ['KTP', 'SURAT_CP', 'DOK_ORGANISASI', 'DOK_PENGAJUAN', 'FOTO_HIBAH', 'BUKTI_KIRIM', 'BUKTI_TERIMA'] as const;
export const FILE_SUBJECTS = ['DONATUR', 'ORGANISASI', 'CP', 'PENGIRIMAN'] as const;

export class UploadIntentDto {
  @ApiProperty({ enum: FILE_KINDS }) @IsIn(FILE_KINDS as unknown as string[])
  kind: (typeof FILE_KINDS)[number];

  @ApiProperty({ enum: FILE_SUBJECTS, description: 'KTP→DONATUR/CP; SURAT_CP→CP; DOK_ORGANISASI/DOK_PENGAJUAN→ORGANISASI; FOTO_HIBAH→DONATUR; BUKTI_KIRIM/BUKTI_TERIMA→PENGIRIMAN' })
  @IsIn(FILE_SUBJECTS as unknown as string[])
  subjectType: (typeof FILE_SUBJECTS)[number];

  @ApiProperty({ description: 'DONATUR: id akun sendiri; CP: id keanggotaan sendiri; ORGANISASI: id organisasi aktif; PENGIRIMAN: id pengiriman' })
  @IsUUID()
  subjectId: string;

  @ApiProperty({ enum: ['image/jpeg', 'image/png', 'application/pdf'] }) @IsIn(['image/jpeg', 'image/png', 'application/pdf'])
  contentType: string;

  @ApiProperty({ maximum: 5242880 }) @IsInt() @Min(1) @Max(5242880)
  sizeBytes: number;
}

export class ViewUrlQuery {
  @ApiPropertyOptional({ enum: ['VERIFIKASI', 'BANDING', 'INVESTIGASI', 'PENGIRIMAN', 'PEMILIK'], description: 'Wajib untuk Admin' })
  @IsOptional() @IsIn(['VERIFIKASI', 'BANDING', 'INVESTIGASI', 'PENGIRIMAN', 'PEMILIK'])
  purposeCode?: string;

  @ApiPropertyOptional({ description: 'Wajib untuk Admin pada berkas sensitivitas TINGGI (10–300 karakter)' })
  @IsOptional() @IsString() @Length(10, 300)
  purposeText?: string;
}
