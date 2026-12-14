import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, Equals, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsLatitude, IsLongitude, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { PageQuery } from '../../common/pagination/pagination';

export class PickupDto {
  @ApiProperty({ example: -6.9301 }) @IsLatitude() lat: number;
  @ApiProperty({ example: 107.7202 }) @IsLongitude() lng: number;
  @ApiProperty({ example: 'Jl. Manisi No. 12, Cibiru (dienkripsi; hanya untuk Donatur & Admin)' }) @IsString() @Length(10, 300) address: string;
  @ApiProperty({ example: 'DEV-CIBIRU' }) @IsString() @Length(1, 20) districtId: string;
}

export class DonationFieldsDto {
  @ApiPropertyOptional({ example: 'Selimut tebal, masih baru, 20 lembar.' }) @IsOptional() @IsString() @MaxLength(300)
  description?: string;
  @ApiProperty({ example: '2026-12-15T01:00:00.000Z' }) @IsDateString()
  readyFrom: string;
  @ApiProperty({ example: '2026-12-20T10:00:00.000Z' }) @IsDateString()
  readyUntil: string;
  @ApiProperty({ enum: ['METODE_1', 'METODE_2'], description: 'METODE_1 = Donatur mengirim; METODE_2 = diatur ASA KITA (ongkir ditanggung organisasi)' }) @IsIn(['METODE_1', 'METODE_2'])
  preferredMethod: 'METODE_1' | 'METODE_2';
}

export class CreateDonationDto extends DonationFieldsDto {
  @ApiProperty({ example: 'BRG-SELIMUT' }) @IsString() @Length(2, 40) catalogItemId: string;
  @ApiProperty({ example: 20 }) @IsInt() @Min(1) @Max(100000) qtyTotal: number;
  @ApiPropertyOptional({ enum: ['BARU', 'LAYAK_PAKAI'], description: 'Wajib untuk BARANG' }) @IsOptional() @IsIn(['BARU', 'LAYAK_PAKAI']) condition?: 'BARU' | 'LAYAK_PAKAI';
  @ApiPropertyOptional({ description: 'MAKANAN: wajib true' }) @IsOptional() @IsBoolean() isHalal?: boolean;
  @ApiPropertyOptional({ description: 'MAKANAN: wajib true (kemasan tersegel)' }) @IsOptional() @IsBoolean() isSealed?: boolean;
  @ApiPropertyOptional({ description: 'MAKANAN: wajib, ≥ sekarang + 2 jam' }) @IsOptional() @IsDateString() bestBefore?: string;
  @ApiProperty({ type: PickupDto }) @ValidateNested() @Type(() => PickupDto) pickup: PickupDto;
  @ApiProperty({ type: [String], description: '1–5 berkas FOTO_HIBAH milik pemanggil' }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(5) @IsUUID('all', { each: true }) photoFileIds: string[];
  @ApiProperty({ description: 'Pernyataan kelayakan barang (wajib true)' }) @IsBoolean() @Equals(true) eligibilityDeclared: boolean;
}

export class UpdateDonationDto extends CreateDonationDto {
  @ApiProperty() @IsInt() @Min(1) version: number;
}

export class ListDonationsQuery extends PageQuery {
  @ApiPropertyOptional({ enum: ['DIAJUKAN', 'PERLU_REVISI', 'TERVERIFIKASI', 'DALAM_PROSES', 'TERSALURKAN', 'DITOLAK', 'DITARIK', 'KEDALUWARSA', 'TIDAK_TERSEDIA'] })
  @IsOptional()
  @IsIn(['DIAJUKAN', 'PERLU_REVISI', 'TERVERIFIKASI', 'DALAM_PROSES', 'TERSALURKAN', 'DITOLAK', 'DITARIK', 'KEDALUWARSA', 'TIDAK_TERSEDIA'])
  status?: string;
}
