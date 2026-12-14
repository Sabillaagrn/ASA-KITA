import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsOptional, IsString, IsUUID, Length, Matches, ValidateNested } from 'class-validator';

export const ADMIN_PERMISSIONS = ['AKSES_DOKUMEN', 'AKSES_IDENTITAS_DONATUR', 'LEGAL_HOLD', 'KELOLA_KONFIGURASI', 'KELOLA_ADMIN', 'LIHAT_RIWAYAT_PERUBAHAN'] as const;

export class NewAdminDto {
  @ApiProperty({ example: 'Admin Ketiga' }) @IsString() @Length(2, 100)
  name: string;
  @ApiProperty({ example: '+6281200000003' }) @Matches(/^(\+?62|0)[1-9][0-9]{7,12}$/)
  phone: string;
}

export class CreateAdminRequestDto {
  @ApiProperty({ enum: ['BUAT_ADMIN', 'BERI_IZIN', 'CABUT_IZIN', 'NONAKTIFKAN_ADMIN'] })
  @IsIn(['BUAT_ADMIN', 'BERI_IZIN', 'CABUT_IZIN', 'NONAKTIFKAN_ADMIN'])
  type: 'BUAT_ADMIN' | 'BERI_IZIN' | 'CABUT_IZIN' | 'NONAKTIFKAN_ADMIN';

  @ApiPropertyOptional() @IsOptional() @IsUUID()
  targetAdminId?: string;

  @ApiPropertyOptional({ enum: ADMIN_PERMISSIONS }) @IsOptional() @IsIn(ADMIN_PERMISSIONS as unknown as string[])
  permission?: (typeof ADMIN_PERMISSIONS)[number];

  @ApiPropertyOptional({ type: NewAdminDto }) @IsOptional() @ValidateNested() @Type(() => NewAdminDto)
  newAdmin?: NewAdminDto;
}

export class ConflictDeclarationDto {
  @ApiProperty({ enum: ['DONATUR', 'ORGANISASI', 'HIBAH', 'PENGAJUAN'] }) @IsIn(['DONATUR', 'ORGANISASI', 'HIBAH', 'PENGAJUAN'])
  subjectType: string;
  @ApiProperty() @IsUUID()
  subjectId: string;
}

export class AdminActivationDto {
  @ApiProperty() @IsUUID()
  otpChallengeId: string;
  @ApiProperty({ example: '123456' }) @Matches(/^\d{4,8}$/)
  code: string;
  @ApiProperty({ example: 'AdminKuat2026' }) @Matches(/^(?=.*[A-Za-z])(?=.*\d).{12,72}$/, { message: 'newPassword Admin minimal 12 karakter, huruf dan angka' })
  newPassword: string;
}

export class RevokeNowDto {
  @ApiProperty({ example: 'PELANGGARAN_PROSEDUR' }) @IsString() @Length(3, 40)
  reasonCode: string;
}
