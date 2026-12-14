import { Module } from '@nestjs/common';
import { AccountDeletionService } from './account-deletion.service';
import { AuthController, MeController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { SessionService } from './session.service';

@Module({
  controllers: [AuthController, MeController],
  providers: [AuthService, SessionService, AuthGuard, AccountDeletionService],
  exports: [AuthService, SessionService, AuthGuard, AccountDeletionService],
})
export class AuthModule {}
