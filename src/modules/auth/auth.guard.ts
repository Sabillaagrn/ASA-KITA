import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ENV, Env } from '../../config/env';
import { AUTH_REQ, AuthRequirement, IS_PUBLIC } from '../../common/decorators/auth.decorator';
import { AppError } from '../../common/errors/app-error';
import type { AppRequest } from '../../common/request-context';
import { Clock } from '../../infrastructure/clock/clock';
import { STEP_UP_FRESH_MS, SessionService } from './session.service';

/**
 * Lapis 1 & 2 otorisasi (Task 04 keamanan §3): sesi + peran aktif + izin.
 * Lapis 3 (guard state machine & kepemilikan objek) ada di service.
 * Endpoint tanpa @Public() WAJIB login.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
    private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AppRequest>();
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    const token = this.extractToken(req);
    if (isPublic) {
      // Endpoint publik tetap mengenali aktor bila ada token valid (opsional).
      if (token) {
        try {
          req.actor = await this.sessions.resolve(token.value, token.via, req.header('x-csrf-token'), req.method);
        } catch {
          req.actor = undefined;
        }
      }
      return true;
    }
    if (!token) throw new AppError('UNAUTHENTICATED');
    const actor = await this.sessions.resolve(token.value, token.via, req.header('x-csrf-token'), req.method);
    req.actor = actor;

    const r = this.reflector.getAllAndOverride<AuthRequirement>(AUTH_REQ, [ctx.getHandler(), ctx.getClass()]) ?? {};
    if (actor.accountType === 'ADMIN' && !actor.stepUpSatisfied && !r.allowPendingStepUp) {
      throw new AppError('STEP_UP_REQUIRED');
    }
    if (r.role) {
      if (!actor.roles.includes(r.role)) throw new AppError('FORBIDDEN');
      if (actor.activeRole !== r.role) throw new AppError('ROLE_REQUIRED', `Aktifkan peran ${r.role} untuk tindakan ini.`);
    }
    if (r.role === 'CP' || r.cpPermission || r.primaryCp) {
      const m = actor.membership;
      if (!m || actor.activeRole !== 'CP') throw new AppError('FORBIDDEN');
      if ((r.cpVerified ?? true) && m.status !== 'TERVERIFIKASI') throw new AppError('FORBIDDEN', 'Keanggotaan CP Anda belum terverifikasi.');
      if (r.primaryCp && m.role !== 'PRIMARY') throw new AppError('PERMISSION_REQUIRED', 'Hanya CP Utama yang dapat melakukan tindakan ini.');
      if (r.cpPermission && m.role !== 'PRIMARY' && !m.permissions.includes(r.cpPermission)) {
        throw new AppError('PERMISSION_REQUIRED', undefined, { permission: r.cpPermission });
      }
    }
    if (r.donorVerified && actor.donor?.status !== 'TERVERIFIKASI') {
      throw new AppError('FORBIDDEN', 'Akun Donatur Anda belum terverifikasi.');
    }
    if (r.adminPermission && !actor.admin?.permissions.includes(r.adminPermission)) {
      throw new AppError('PERMISSION_REQUIRED', undefined, { permission: r.adminPermission });
    }
    if (r.freshStepUp && this.env.ADMIN_STEP_UP_REQUIRED) {
      if (!actor.stepUpAt || this.clock.now().getTime() - actor.stepUpAt.getTime() > STEP_UP_FRESH_MS) {
        throw new AppError('STEP_UP_REQUIRED', 'Tindakan berisiko tinggi memerlukan OTP ulang (step-up).');
      }
    }
    return true;
  }

  private extractToken(req: AppRequest): { value: string; via: 'bearer' | 'cookie' } | null {
    const h = req.header('authorization');
    if (h?.startsWith('Bearer ')) return { value: h.slice(7).trim(), via: 'bearer' };
    const c = (req as any).cookies?.[this.env.SESSION_COOKIE_NAME];
    if (typeof c === 'string' && c.length > 0) return { value: c, via: 'cookie' };
    return null;
  }
}
