import { Global, Module } from '@nestjs/common';
import { ScoringService } from './scoring.service';

/** Penyedia skor bersama (verifikasi, kalibrasi, matching). */
@Global()
@Module({ providers: [ScoringService], exports: [ScoringService] })
export class MatchingCoreModule {}
