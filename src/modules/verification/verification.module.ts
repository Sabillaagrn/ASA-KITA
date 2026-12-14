import { Module } from '@nestjs/common';
import { MatchingCoreModule } from '../matching/matching-core.module';
import { VerificationController } from './verification.controller';
import { VerificationService } from './verification.service';

@Module({ imports: [MatchingCoreModule], controllers: [VerificationController], providers: [VerificationService], exports: [VerificationService] })
export class VerificationModule {}
