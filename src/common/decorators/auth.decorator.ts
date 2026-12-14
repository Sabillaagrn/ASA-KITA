import { SetMetadata, createParamDecorator, ExecutionContext, applyDecorators } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiHeader } from '@nestjs/swagger';
import type { ActiveRole, AdminPermission, CpPermission } from '../../database/db.types';
import type { AppRequest, Actor } from '../request-context';

export interface AuthRequirement {
  /** Peran aktif yang wajib. */
  role?: ActiveRole;
  /** Hanya untuk role CP: keanggotaan harus TERVERIFIKASI (default true). */
  cpVerified?: boolean;
  /** Izin CP yang dapat didelegasikan; CP Utama selalu lolos. */
  cpPermission?: CpPermission;
  /** Hak eksklusif CP Utama (tidak dapat didelegasikan). */
  primaryCp?: boolean;
  /** Donatur harus TERVERIFIKASI. */
  donorVerified?: boolean;
  adminPermission?: AdminPermission;
  /** Wajib step-up OTP dalam 15 menit terakhir (Admin berisiko tinggi). */
  freshStepUp?: boolean;
  /** Boleh dipanggil walau Admin belum step-up (mis. /auth/step-up, /me, logout). */
  allowPendingStepUp?: boolean;
}

export const IS_PUBLIC = 'asa:isPublic';
export const AUTH_REQ = 'asa:authReq';
export const SKIP_IDEMPOTENCY = 'asa:skipIdempotency';

export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC, true);
export const Auth = (req: AuthRequirement = {}): MethodDecorator & ClassDecorator =>
  applyDecorators(SetMetadata(AUTH_REQ, req), ApiBearerAuth('bearer'), ApiCookieAuth('cookie'));
export const SkipIdempotency = (): MethodDecorator => SetMetadata(SKIP_IDEMPOTENCY, true);
export const IdempotencyHeader = (): MethodDecorator =>
  ApiHeader({ name: 'Idempotency-Key', required: true, description: 'UUID unik per tindakan; respons sukses disimpan 24 jam' });

export const CurrentActor = createParamDecorator((_data: unknown, ctx: ExecutionContext): Actor => {
  const req = ctx.switchToHttp().getRequest<AppRequest>();
  return req.actor!;
});

export const RequestId = createParamDecorator((_data: unknown, ctx: ExecutionContext): string => {
  return ctx.switchToHttp().getRequest<AppRequest>().requestId;
});
