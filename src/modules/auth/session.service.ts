import { Inject, Injectable } from '@nestjs/common';
import { ENV, Env } from '../../config/env';
import { Clock, DAY, HOUR, MINUTE, addMs } from '../../infrastructure/clock/clock';
import { CryptoService } from '../../infrastructure/crypto/crypto.service';
import { DatabaseService, Db, Tx } from '../../database/database.service';
import type { AccountType, ActiveRole } from '../../database/db.types';
import type { Actor } from '../../common/request-context';
import { AppError } from '../../common/errors/app-error';

/** TD-16 (asumsi, dapat dikonfigurasi): masa sesi per jenis akun. */
export const SESSION_POLICY = {
  USER: { idleMs: 30 * DAY, absoluteMs: 90 * DAY },
  ADMIN: { idleMs: 30 * MINUTE, absoluteMs: 12 * HOUR },
} as const;
export const STEP_UP_FRESH_MS = 15 * MINUTE;

export interface IssuedSession {
  token: string;
  csrfToken: string;
  sessionId: string;
  expiresAt: Date;
}

@Injectable()
export class SessionService {
  constructor(
    private readonly database: DatabaseService,
    private readonly crypto: CryptoService,
    private readonly clock: Clock,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async issue(db: Db | Tx, accountId: string, accountType: AccountType, activeRole: ActiveRole | null, activeMembershipId: string | null): Promise<IssuedSession> {
    const token = `sess_${this.crypto.randomToken(32)}`;
    const csrfToken = this.crypto.randomToken(24);
    const now = this.clock.now();
    const policy = SESSION_POLICY[accountType];
    const idle = addMs(now, policy.idleMs);
    const absolute = addMs(now, policy.absoluteMs);
    const row = await db
      .insertInto('sessions')
      .values({
        account_id: accountId,
        token_hash: this.crypto.sha256(token),
        csrf_token_hash: this.crypto.sessionHmac(csrfToken),
        active_role: activeRole,
        active_membership_id: activeMembershipId,
        created_at: now,
        last_seen_at: now,
        idle_expires_at: idle,
        absolute_expires_at: absolute,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return { token, csrfToken, sessionId: row.id, expiresAt: idle < absolute ? idle : absolute };
  }

  async revokeAllForAccount(db: Db | Tx, accountId: string, exceptSessionId?: string): Promise<void> {
    let q = db.updateTable('sessions').set({ revoked_at: this.clock.now() }).where('account_id', '=', accountId).where('revoked_at', 'is', null);
    if (exceptSessionId) q = q.where('id', '<>', exceptSessionId);
    await q.execute();
  }

  async revoke(db: Db | Tx, sessionId: string): Promise<void> {
    await db.updateTable('sessions').set({ revoked_at: this.clock.now() }).where('id', '=', sessionId).execute();
  }

  verifyCsrf(sessionCsrfHash: Buffer | null, provided: string | undefined): boolean {
    if (!sessionCsrfHash || !provided) return false;
    return this.crypto.safeEqual(sessionCsrfHash, this.crypto.sessionHmac(provided));
  }

  /** Muat aktor dari token. Izin dibaca dari DB setiap permintaan (NFR-030). */
  async resolve(token: string, via: 'bearer' | 'cookie', csrfHeader?: string, method = 'GET'): Promise<Actor> {
    const db = this.database.db;
    const now = this.clock.now();
    const s = await db
      .selectFrom('sessions')
      .innerJoin('accounts', 'accounts.id', 'sessions.account_id')
      .select([
        'sessions.id as session_id',
        'sessions.account_id',
        'sessions.active_role',
        'sessions.step_up_at',
        'sessions.idle_expires_at',
        'sessions.absolute_expires_at',
        'sessions.last_seen_at',
        'sessions.csrf_token_hash',
        'accounts.account_type',
        'accounts.status as account_status',
      ])
      .where('sessions.token_hash', '=', this.crypto.sha256(token))
      .where('sessions.revoked_at', 'is', null)
      .executeTakeFirst();
    if (!s) throw new AppError('UNAUTHENTICATED');
    if (s.idle_expires_at <= now || s.absolute_expires_at <= now) {
      await this.revoke(db, s.session_id);
      throw new AppError('SESSION_EXPIRED');
    }
    if (!['AKTIF', 'DALAM_PENGHAPUSAN'].includes(s.account_status)) {
      throw new AppError('UNAUTHENTICATED', 'Akun tidak aktif.');
    }
    if (via === 'cookie' && !['GET', 'HEAD', 'OPTIONS'].includes(method) && !this.verifyCsrf(s.csrf_token_hash, csrfHeader)) {
      throw new AppError('CSRF_TOKEN_INVALID');
    }
    if (now.getTime() - s.last_seen_at.getTime() > MINUTE) {
      const policy = SESSION_POLICY[s.account_type];
      const idle = addMs(now, policy.idleMs);
      await db
        .updateTable('sessions')
        .set({ last_seen_at: now, idle_expires_at: idle < s.absolute_expires_at ? idle : s.absolute_expires_at })
        .where('id', '=', s.session_id)
        .execute();
    }
    return this.buildActor(db, s.account_id, s.account_type, s.session_id, s.active_role, s.step_up_at, via);
  }

  async buildActor(
    db: Db | Tx,
    accountId: string,
    accountType: AccountType,
    sessionId: string,
    sessionRole: ActiveRole | null,
    stepUpAt: Date | null,
    via: 'bearer' | 'cookie',
  ): Promise<Actor> {
    const roles: ActiveRole[] = [];
    let donor: Actor['donor'] = null;
    let membership: Actor['membership'] = null;
    let admin: Actor['admin'] = null;
    if (accountType === 'ADMIN') {
      const ap = await db.selectFrom('admin_profiles').select('status').where('account_id', '=', accountId).executeTakeFirst();
      if (ap?.status === 'AKTIF') {
        const perms = await db.selectFrom('admin_permissions').select('permission').where('admin_id', '=', accountId).execute();
        admin = { permissions: perms.map((p) => p.permission) };
        roles.push('ADMIN');
      }
    } else {
      const dp = await db
        .selectFrom('donor_profiles')
        .select(['verification_status', 'is_anonymous', 'display_name'])
        .where('account_id', '=', accountId)
        .executeTakeFirst();
      if (dp) {
        donor = { status: dp.verification_status, isAnonymous: dp.is_anonymous, displayName: dp.display_name };
        roles.push('DONATUR');
      }
      const m = await db
        .selectFrom('cp_memberships')
        .innerJoin('organizations', 'organizations.id', 'cp_memberships.organization_id')
        .select(['cp_memberships.id', 'cp_memberships.organization_id', 'cp_memberships.role', 'cp_memberships.status', 'organizations.status as org_status'])
        .where('cp_memberships.account_id', '=', accountId)
        .where('cp_memberships.status', 'not in', ['NONAKTIF', 'DITOLAK'])
        .executeTakeFirst();
      if (m) {
        const perms =
          m.role === 'OPERATIONAL'
            ? (await db.selectFrom('cp_permissions').select('permission').where('membership_id', '=', m.id).execute()).map((p) => p.permission)
            : [];
        membership = { id: m.id, organizationId: m.organization_id, organizationStatus: m.org_status, role: m.role, status: m.status, permissions: perms };
        roles.push('CP');
      }
    }
    const activeRole = sessionRole && roles.includes(sessionRole) ? sessionRole : (roles[0] ?? null);
    const stepUpSatisfied = accountType !== 'ADMIN' || !this.env.ADMIN_STEP_UP_REQUIRED || stepUpAt !== null;
    return { accountId, accountType, sessionId, activeRole, roles, donor, membership, admin, stepUpAt, stepUpSatisfied, authVia: via };
  }
}
