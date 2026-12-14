import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, Length } from 'class-validator';

export class CreateDonorProfileDto {
  @ApiPropertyOptional({ example: 'Hamba Allah', description: 'Nama tampilan bila tidak anonim (≤ 60)' })
  @IsOptional() @IsString() @Length(2, 60)
  displayName?: string;

  @ApiProperty({ example: true, description: 'Anonim terhadap organisasi penerima (FR-041)' })
  @IsBoolean()
  isAnonymous: boolean;
}

export class UpdateDonorProfileDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 60)
  displayName?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean()
  isAnonymous?: boolean;
}
