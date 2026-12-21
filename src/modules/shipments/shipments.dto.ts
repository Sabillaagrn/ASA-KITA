import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min } from 'class-validator';

export class Method1DetailsDto {
  @ApiProperty({ enum: ['ANTAR_SENDIRI', 'KURIR_PIHAK_KETIGA'] }) @IsIn(['ANTAR_SENDIRI', 'KURIR_PIHAK_KETIGA']) mode: 'ANTAR_SENDIRI' | 'KURIR_PIHAK_KETIGA';
  @ApiPropertyOptional({ description: 'Wajib untuk KURIR_PIHAK_KETIGA' }) @IsOptional() @IsString() @Length(2, 100) courierName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 60) trackingNo?: string;
  @ApiPropertyOptional({ description: 'KURIR_PIHAK_KETIGA: wajib diisi true/false — apakah organisasi dibebani ongkir. false = pernyataan Donatur Rp0 untuk organisasi.' }) @IsOptional() @IsBoolean() feeToOrg?: boolean;
  @ApiPropertyOptional({ description: 'Rupiah, > 0 bila feeToOrg=true' }) @IsOptional() @IsInt() @Min(1) @Max(10_000_000) feeAmount?: number;
  @ApiPropertyOptional({ description: 'Rincian biaya (wajib bila feeToOrg=true)', example: 'Ongkir kurir instan 18.000 + biaya bungkus 2.000' }) @IsOptional() @IsString() @Length(10, 300) feeBreakdown?: string;
  @ApiPropertyOptional({ enum: ['BAYAR_DI_TUJUAN', 'DIBAYAR_ORG_SAAT_PESAN'] }) @IsOptional() @IsIn(['BAYAR_DI_TUJUAN', 'DIBAYAR_ORG_SAAT_PESAN']) paymentMode?: 'BAYAR_DI_TUJUAN' | 'DIBAYAR_ORG_SAAT_PESAN';
  @ApiProperty({ example: '2026-12-15T09:00:00.000Z' }) @IsDateString() eta: string;
}

export class MethodChangeDto {
  @ApiProperty({ enum: ['METODE_1', 'METODE_2'] }) @IsIn(['METODE_1', 'METODE_2']) method: 'METODE_1' | 'METODE_2';
  @ApiPropertyOptional({ description: 'Wajib true bila Donatur anonim pindah ke METODE_1' }) @IsOptional() @IsBoolean() acknowledgedAnonymityWarning?: boolean;
}

export class Method2DetailsDto {
  @ApiProperty() @IsUUID() courierServiceId: string;
  @ApiProperty({ description: 'Rupiah; boleh 0 hanya untuk RELAWAN', example: 25000 }) @IsInt() @Min(0) @Max(10_000_000) estimatedFee: number;
  @ApiProperty({ enum: ['BAYAR_DI_TUJUAN', 'DIBAYAR_ORG_SAAT_PESAN'] }) @IsIn(['BAYAR_DI_TUJUAN', 'DIBAYAR_ORG_SAAT_PESAN']) paymentMode: 'BAYAR_DI_TUJUAN' | 'DIBAYAR_ORG_SAAT_PESAN';
  @ApiProperty({ example: '2026-12-15T02:00:00.000Z' }) @IsDateString() pickupSchedule: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(10, 300) feeBreakdown?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) version?: number;
}

export class QuoteDecisionDto {
  @ApiProperty({ description: 'Versi penawaran yang dilihat' }) @IsInt() @Min(1) version: number;
}

export class QuoteRejectDto {
  @ApiProperty({ example: 'ONGKIR_TERLALU_MAHAL' }) @IsString() @Length(2, 40) reasonCode: string;
}

export class BookingDto {
  @ApiProperty({ example: 'GRAB-8812771' }) @IsString() @Length(2, 60) bookingRef: string;
  @ApiProperty({ example: 'Kurir Lokal Cibiru' }) @IsString() @Length(2, 100) courierName: string;
  @ApiProperty({ example: '+6281299990000', description: 'Disimpan terenkripsi' }) @IsString() @Length(6, 30) courierContact: string;
  @ApiProperty({ example: 25000 }) @IsInt() @Min(0) @Max(10_000_000) actualFee: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 60) trackingNo?: string;
}

export class FeeRevisionDto {
  @ApiProperty({ example: 32000 }) @IsInt() @Min(1) @Max(10_000_000) newAmount: number;
  @ApiProperty({ example: 'Tarif kurir naik karena hujan (surge).' }) @IsString() @Length(10, 300) feeBreakdown: string;
}

export class ReasonCodeDto {
  @ApiProperty({ example: 'KURIR_TIDAK_DATANG' }) @IsString() @Length(2, 40) reasonCode: string;
}

export class DispatchDto {
  @ApiProperty({ type: [String], description: '≥ 1 berkas BUKTI_KIRIM milik pemanggil (subjek PENGIRIMAN)' }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(3) @IsUUID('all', { each: true }) proofFileIds: string[];
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 60) trackingNo?: string;
}

export class FailDto extends ReasonCodeDto {
  @ApiProperty({ description: 'true → hibah kembali TERVERIFIKASI; false → TIDAK_TERSEDIA' }) @IsBoolean() itemStillAvailable: boolean;
}

export class ReceiptDto {
  @ApiProperty({ type: [String], description: '1–3 berkas BUKTI_TERIMA (tanpa wajah)' }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(3) @IsUUID('all', { each: true }) photoFileIds: string[];
  @ApiProperty() @IsBoolean() qtyOk: boolean;
  @ApiProperty() @IsBoolean() fitOk: boolean;
  @ApiProperty({ example: 20 }) @IsInt() @Min(0) qtyReceived: number;
  @ApiPropertyOptional({ minimum: 1, maximum: 5 }) @IsOptional() @IsInt() @Min(1) @Max(5) rating?: number;
  @ApiPropertyOptional({ example: 'Terima kasih, semoga berkah.' }) @IsOptional() @IsString() @MaxLength(300) prayer?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() prayerPublic?: boolean;
}

export class PaymentStatusDto {
  @ApiProperty({ enum: ['BELUM', 'SUDAH'] }) @IsIn(['BELUM', 'SUDAH']) paymentStatus: 'BELUM' | 'SUDAH';
  @ApiPropertyOptional({ example: 30000 }) @IsOptional() @IsInt() @Min(0) @Max(10_000_000) paidAmount?: number;
}

export class CompleteDto {
  @ApiProperty({ enum: ['LOLOS', 'GAGAL'], description: 'Hasil CK-SHP-05 (bukti terima sesuai, tanpa wajah)' }) @IsIn(['LOLOS', 'GAGAL']) ckShp05: 'LOLOS' | 'GAGAL';
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class ReplaceProofDto {
  @ApiProperty({ description: 'Berkas pengganti (jenis sama, milik Anda, sudah diunggah)' }) @IsUUID() newFileId: string;
}

export class ReuploadDto {
  @ApiProperty() @IsUUID() fileId: string;
  @ApiProperty({ example: 'Foto memperlihatkan wajah penerima; mohon unggah ulang.' }) @IsString() @Length(5, 300) reason: string;
}
