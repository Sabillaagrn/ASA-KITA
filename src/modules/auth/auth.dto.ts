import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Equals, IsBoolean, IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

const PHONE_RE = /^(\+?62|0)[1-9][0-9]{7,12}$/;
const PASSWORD_RE = /^(?=.*[A-Za-z])(?=.*\d).{8,72}$/;

export class RegisterDto {
  @ApiProperty({ example: 'Siti Aminah', minLength: 2, maxLength: 100 })
  @IsString() @Length(2, 100)
  name: string;

  @ApiProperty({ example: '+6281234567890', description: 'No. WhatsApp Indonesia (+62/08…)' })
  @Matches(PHONE_RE, { message: 'phone harus No. WA Indonesia yang valid' })
  phone: string;

  @ApiProperty({ example: 'DEV-CIBIRU' })
  @IsString() @Length(1, 20)
  districtId: string;

  @ApiProperty({ example: 'Rahasia123', description: 'Minimal 8 karakter, gabungan huruf & angka' })
  @Matches(PASSWORD_RE, { message: 'password minimal 8 karakter dan memuat huruf serta angka' })
  password: string;

  @ApiProperty({ example: true, description: 'Pernyataan usia ≥ 17 tahun (FR-008)' })
  @Equals(true, { message: 'ageConfirmed wajib true' })
  ageConfirmed: boolean;

  @ApiProperty({ example: '2026-12-v1', description: 'Versi persetujuan pemrosesan data (UU PDP) yang disetujui' })
  @IsString() @Length(1, 20)
  consentVersion: string;

  @ApiPropertyOptional({ example: 'siti@example.com', description: 'Opsional, bukan identitas login (RD-15)' })
  @IsOptional() @IsEmail() @MaxLength(120)
  email?: string;
}

export class OtpVerifyDto {
  @ApiProperty() @IsUUID()
  otpChallengeId: string;

  @ApiProperty({ example: '1234' }) @Matches(/^\d{4,8}$/, { message: 'code harus angka 4–8 digit' })
  code: string;
}

export class OtpResendDto {
  @ApiProperty() @IsUUID()
  otpChallengeId: string;
}

export class LoginDto {
  @ApiProperty({ example: '+6281234567890' })
  @IsString() @MaxLength(20)
  phone: string;

  @ApiProperty({ example: 'Rahasia123' })
  @IsString() @MinLength(1) @MaxLength(72)
  password: string;
}

export class PasswordResetRequestDto {
  @ApiProperty({ example: '+6281234567890' })
  @Matches(PHONE_RE, { message: 'phone harus No. WA Indonesia yang valid' })
  phone: string;
}

export class PasswordResetConfirmDto extends OtpVerifyDto {
  @ApiProperty({ example: 'BaruRahasia456' })
  @Matches(PASSWORD_RE, { message: 'newPassword minimal 8 karakter dan memuat huruf serta angka' })
  newPassword: string;
}

export class ActiveRoleDto {
  @ApiProperty({ enum: ['DONATUR', 'CP', 'ADMIN'] })
  @IsIn(['DONATUR', 'CP', 'ADMIN'])
  role: 'DONATUR' | 'CP' | 'ADMIN';
}

export class UpdateMeDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 100)
  name?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 20)
  districtId?: string;

  @ApiPropertyOptional({ enum: [100, 125, 150], description: 'Skala teks (FR-010)' })
  @IsOptional() @IsInt() @Min(100) @Max(200)
  textScale?: number;

  @ApiPropertyOptional() @IsOptional() @IsEmail() @MaxLength(120)
  email?: string;
}

export class ConsentDto {
  @ApiProperty({ example: '2026-12-v1' }) @IsString() @Length(1, 20)
  version: string;
}

export class PhoneChangeDto {
  @ApiProperty({ example: '+6281299990000' })
  @Matches(PHONE_RE, { message: 'newPhone harus No. WA Indonesia yang valid' })
  newPhone: string;
}

export class DeletionRequestDto {
  @ApiProperty({ example: 'HAPUS AKUN SAYA', description: 'Frasa konfirmasi harus persis' })
  @Equals('HAPUS AKUN SAYA', { message: 'confirmPhrase harus "HAPUS AKUN SAYA"' })
  confirmPhrase: string;
}

export class StepUpDto extends OtpVerifyDto {}

export class BoolDto {
  @ApiProperty() @IsBoolean()
  value: boolean;
}
