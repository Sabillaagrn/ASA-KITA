import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AdminGovernanceController } from './admin-governance.controller';
import { AdminGovernanceService } from './admin-governance.service';

@Module({ imports: [AuthModule], controllers: [AdminGovernanceController], providers: [AdminGovernanceService], exports: [AdminGovernanceService] })
export class AdminModule {}
