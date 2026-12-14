import { Global, Module } from '@nestjs/common';
import { MatchCancellationService } from './match-cancellation.service';

@Global()
@Module({ providers: [MatchCancellationService], exports: [MatchCancellationService] })
export class DomainModule {}
