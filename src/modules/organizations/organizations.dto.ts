import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsLatitude, IsLongitude, IsOptional, IsString, IsUUID, Length, Matches, MaxLength, Min } from 'class-validator';

export class CreateOrganizationDto {
  @ApiProperty({ example: 'Posko Peduli RW 05' }) @IsString() @Length(3, 150)
  name: string;
  @ApiProperty({ example: 'DAPUR_UMUM_POSKO' }) @IsString() @Length(2, 30)
  categoryCode: string;
  @ApiPropertyOptional({ description: 'Wajib bila categoryCode = LAINNYA' }) @IsOptional() @IsString() @Length(2, 60)
  categoryOther?: string;
  @ApiProperty({ example: 'Jl. Cibiru Hilir No. 5, RT 02/RW 05' }) @IsString() @Length(10, 300)
  addressLine: string;
  @ApiProperty({ example: 'DEV-CIBIRU' }) @IsString() @Length(1, 20)
  districtId: string;
  @ApiProperty({ example: -6.93712 }) @IsLatitude()
  lat: number;
  @ApiProperty({ example: 107.71806 }) @IsLongitude()
  lng: number;
  @ApiProperty({ example: 'Dapur umum warga terdampak banjir, melayani 40 keluarga.' }) @IsString() @MaxLength(1000)
  description: string;
  @ApiPropertyOptional({ description: 'Setuju nama organisasi tampil di dasbor publik (FR-055)' }) @IsOptional() @IsBoolean()
  publicNameConsent?: boolean;
  @ApiPropertyOptional({ example: 'Ketua Posko' }) @IsOptional() @IsString() @Length(2, 60)
  positionTitle?: string;
}

export class UpdateOrganizationDto {
  @ApiProperty({ description: 'Versi organisasi saat ini (optimistic concurrency)' }) @IsInt() @Min(1)
  version: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(3, 150) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 30) categoryCode?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 60) categoryOther?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(10, 300) addressLine?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 20) districtId?: string;
  @ApiPropertyOptional() @IsOptional() @IsLatitude() lat?: number;
  @ApiPropertyOptional() @IsOptional() @IsLongitude() lng?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() publicNameConsent?: boolean;
}

export class InviteCpDto {
  @ApiProperty({ example: '+6281299991111' }) @Matches(/^(\+?62|0)[1-9][0-9]{7,12}$/, { message: 'phone harus No. WA Indonesia yang valid' })
  phone: string;
  @ApiPropertyOptional({ example: 'Bendahara' }) @IsOptional() @IsString() @Length(2, 60)
  positionTitle?: string;
}

export const DELEGABLE = ['KELOLA_PENGAJUAN', 'KELOLA_PENERIMAAN', 'SETUJUI_ONGKIR'] as const;

export class SetPermissionsDto {
  @ApiProperty({ enum: DELEGABLE, isArray: true, description: 'Hanya izin yang dapat didelegasikan (A2)' })
  @IsArray() @ArrayUnique() @IsIn(DELEGABLE as unknown as string[], { each: true })
  permissions: (typeof DELEGABLE)[number][];
}

export class ReasonDto {
  @ApiProperty({ example: 'TIDAK_AKTIF_LAGI' }) @IsString() @Length(3, 40)
  reasonCode: string;
}

export class PrimaryTransferDto {
  @ApiProperty() @IsUUID()
  targetMembershipId: string;
}

export class AdminPrimaryTransferDto extends PrimaryTransferDto {
  @ApiProperty({ example: 'CP Utama nonaktif karena pindah domisili' }) @IsString() @Length(10, 300)
  reason: string;
}
