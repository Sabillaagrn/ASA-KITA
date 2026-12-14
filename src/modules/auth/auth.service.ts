import { Inject, Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';
import { sql } from 'kysely';
import { ENV, Env } from '../../config/env';
import { AppError } from '../../common/errors/app-error';
import type { Actor } from '../../common/request-context';
import { DatabaseService, Db, Tx } from '../../database/database.service';
import type { ActiveRole, OtpPurpose } from '../../database/db.types';
import { Clock, HOUR, MINUTE, addMs } from '../../infrastructure/clock/clock';
import { CryptoService, maskPhone, normalizePhone } from '../../infrastructure/crypto/crypto.service';
import { MESSAGE_SENDER, MessageSender } from '../../infrastructure/whatsapp/message-sender';
import { AuditService, SYSTEM_ACTOR, auditActorOf } from '../audit/audit.service';
import { BusinessConfigService } from '../platform/business-config.service';
import { RateLimitService } from '../platform/rate-limit.service';
import { TransitionsService } from '../platform/transitions.service';
import type { LoginDto, RegisterDto, UpdateMeDto } from './auth.dto';
import { IssuedSession, SessionService } from './session.service';

const COMMON_PASSWORDS = new Set(['password1', 'qwerty123', '12345678a', 'bismillah1', 'indonesia1', 'admin1234', 'abc12345', 'password123']);
const MAX_OTP_ATTEMPTS = 5;
const RESEND_MIN_MS = 45_000;
const LOCK_MS = 15 * MINUTE;
const MAX_LOGIN_FAILURES = 5;

export interface LoginResult extends IssuedSession {
  roles: ActiveRole[];
  activeRole: ActiveRole | null;
  stepUpRequired: boolean;
  stepUpChallengeId: string | null;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly database: DatabaseService,
    private readonly crypto: CryptoService,
    private readonly clock: Clock,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly transitions: TransitionsService,
    private readonly rate: RateLimitService,
    private readonly config: BusinessConfigService,
    @Inject(MESSAGE_SENDER) private readonly sender: MessageSender,
    @Inject(ENV) private readonly env: Env,
  ) {}

  get db(): Db {
    return this.database.db;
  }

  hashPassword(pw: string): Promise<string> {
    const test = this.env.NODE_ENV === 'test';
    return argon2.hash(pw, { type: argon2.argon2id, memoryCost: test ? 8192 : 65536, timeCost: test ? 2 : 3, parallelism: 1 });
  }

  private assertPasswordPolicy(pw: string): void {
    if (COMMON_PASSWORDS.has(pw.toLowerCase())) {
      throw new AppError('VALIDATION_ERROR', 'Kata sandi terlalu umum.', [{ field: 'password', message: 'kata sandi terlalu umum' }]);
    }
  }

  phoneOrThrow(raw: string, field = 'phone'): string {
    const p = normalizePhone(raw);
    if (!p) throw new AppError('VALIDATION_ERROR', undefined, [{ field, message: `${field} harus No. WA Indonesia yang valid` }]);
    return p;
  }

  // ------------------------------------------------------------------ OTP
  async createOtp(
    db: Db | Tx,
    phone: string,
    purpose: OtpPurpose,
    accountId: string | null,
    ip: string,
    payload: Record<string, unknown> | null = null,
    send = true,
  ): Promise<{ otpChallengeId: string; expiresAt: Date; resendAvailableAt: Date; digits: number }> {
    const phoneHmac = this.crypto.hmac(phone);
    await this.rate.hit(`otp:phone:${phoneHmac.toString('hex')}`, HOUR, 5);
    await this.rate.hit(`otp:ip:${this.crypto.sha256(ip).toString('hex').slice(0, 32)}`, HOUR, 20);
    const cfg = await this.config.active(this.db);
    const digits = ['STEP_UP_ADMIN', 'AKTIVASI_ADMIN'].includes(purpose) || purpose === 'RESET_SANDI' ? this.env.OTP_DIGITS_ADMIN : this.env.OTP_DIGITS_DEFAULT;
    const code = this.crypto.otpCode(digits);
    const now = this.clock.now();
    const expiresAt = addMs(now, cfg.params.timeouts.TO10_otpMinutes * MINUTE);
    const row = await db
      .insertInto('otp_challenges')
      .values({
        phone_hmac: phoneHmac,
        account_id: accountId,
        purpose,
        code_hmac: this.crypto.hmac(code, 'otp'),
        digits,
        payload: payload ? JSON.stringify(payload) : null,
        expires_at: expiresAt,
        last_sent_at: now,
        created_at: now,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    if (send) await this.sender.send(phone, `OTP_${purpose}`, { code });
    return { otpChallengeId: row.id, expiresAt, resendAvailableAt: addMs(now, RESEND_MIN_MS), digits };
  }

  /** Validasi OTP: maksimal 5 percobaan, kedaluwarsa TO-10, satu kali pakai. */
  async consumeOtp(tx: Tx, challengeId: string, code: string, purposes: OtpPurpose[]) {
    // Dibaca tanpa kunci: percobaan salah dicatat di luar transaksi (autocommit) agar tidak ikut rollback.
    const ch = await tx.selectFrom('otp_challenges').selectAll().where('id', '=', challengeId).executeTakeFirst();
    if (!ch || !purposes.includes(ch.purpose) || ch.consumed_at) throw new AppError('OTP_INVALID');
    const now = this.clock.now();
    if (ch.expires_at <= now) throw new AppError('OTP_EXPIRED');
    if (ch.attempts >= MAX_OTP_ATTEMPTS) throw new AppError('ACCOUNT_LOCKED', 'Terlalu banyak percobaan OTP. Minta kode baru.');
    const ok = this.crypto.safeEqual(ch.code_hmac, this.crypto.hmac(code, 'otp'));
    if (!ok) {
      const upd = await this.database.db
        .updateTable('otp_challenges')
        .set({ attempts: sql`attempts + 1` })
        .where('id', '=', ch.id)
        .returning('attempts')
        .executeTakeFirstOrThrow();
      if (upd.attempts >= MAX_OTP_ATTEMPTS) throw new AppError('ACCOUNT_LOCKED', 'Terlalu banyak percobaan OTP. Minta kode baru.');
      throw new AppError('OTP_INVALID', undefined, { attemptsLeft: MAX_OTP_ATTEMPTS - upd.attempts });
    }
    const consumed = await tx
      .updateTable('otp_challenges')
      .set({ consumed_at: now, attempts: sql`attempts + 1` })
      .where('id', '=', ch.id)
      .where('consumed_at', 'is', null)
      .where('attempts', '<', MAX_OTP_ATTEMPTS)
      .returning('id')
      .executeTakeFirst();
    if (!consumed) throw new AppError('OTP_INVALID');
    return ch;
  }

  async resendOtp(challengeId: string, ip: string) {
    const ch = await this.db.selectFrom('otp_challenges').selectAll().where('id', '=', challengeId).executeTakeFirst();
    if (!ch || ch.consumed_at) throw new AppError('NOT_FOUND');
    const now = this.clock.now();
    if (now.getTime() - ch.last_sent_at.getTime() < RESEND_MIN_MS) {
      const wait = Math.ceil((RESEND_MIN_MS - (now.getTime() - ch.last_sent_at.getTime())) / 1000);
      throw new AppError('RATE_LIMITED', `Tunggu ${wait} detik sebelum mengirim ulang.`, { retryAfterSeconds: wait }, { 'Retry-After': String(wait) });
    }
    // Nomor tujuan diambil dari akun (OTP tidak menyimpan nomor mentah); untuk GANTI_NOMOR dari payload terenkripsi.
    const phone = await this.phoneForChallenge(ch);
    if (!phone) throw new AppError('NOT_FOUND');
    const fresh = await this.createOtp(this.db, phone, ch.purpose, ch.account_id, ip, (ch.payload as any) ?? null);
    await this.db.updateTable('otp_challenges').set({ consumed_at: now }).where('id', '=', ch.id).execute();
    return fresh;
  }

  private async phoneForChallenge(ch: { account_id: string | null; payload: unknown }): Promise<string | null> {
    const p = ch.payload as { newPhoneEnc?: string } | null;
    if (p?.newPhoneEnc) return this.crypto.decrypt(Buffer.from(p.newPhoneEnc, 'base64'));
    if (!ch.account_id) return null;
    const acc = await this.db.selectFrom('accounts').select('phone_enc').where('id', '=', ch.account_id).executeTakeFirst();
    return this.crypto.decrypt(acc?.phone_enc);
  }

  // ------------------------------------------------------------------ Registrasi
  async register(dto: RegisterDto, ip: string, requestId: string) {
    const phone = this.phoneOrThrow(dto.phone);
    this.assertPasswordPolicy(dto.password);
    if (dto.consentVersion !== this.env.CONSENT_VERSION) {
      throw new AppError('VALIDATION_ERROR', 'Versi persetujuan tidak berlaku.', [{ field: 'consentVersion', message: `versi aktif ${this.env.CONSENT_VERSION}` }]);
    }
    const district = await this.db.selectFrom('districts').select('id').where('id', '=', dto.districtId).executeTakeFirst();
    if (!district) throw new AppError('VALIDATION_ERROR', undefined, [{ field: 'districtId', message: 'kecamatan tidak dikenal' }]);
    const phoneHmac = this.crypto.hmac(phone);
    const passwordHash = await this.hashPassword(dto.password);
    const now = this.clock.now();
    return this.database.transaction(async (tx) => {
      const existing = await tx.selectFrom('accounts').select(['id', 'status']).where('phone_hmac', '=', phoneHmac).where('status', '<>', 'DIHAPUS').forUpdate().executeTakeFirst();
      let accountId: string;
      if (existing && existing.status !== 'MENUNGGU_OTP') {
        // Pesan umum: tidak membocorkan pemilik nomor.
        throw new AppError('DUPLICATE', 'Nomor sudah terdaftar. Silakan masuk atau pulihkan kata sandi.');
      }
      const values = {
        name: dto.name.trim(),
        phone_enc: this.crypto.encrypt(phone),
        phone_hmac: phoneHmac,
        email_enc: dto.email ? this.crypto.encrypt(dto.email.toLowerCase()) : null,
        district_id: dto.districtId,
        password_hash: passwordHash,
        age_declared_at: now,
      };
      if (existing) {
        accountId = existing.id;
        await tx.updateTable('accounts').set(values).where('id', '=', accountId).execute();
      } else {
        accountId = (await tx.insertInto('accounts').values({ ...values, status: 'MENUNGGU_OTP' }).returning('id').executeTakeFirstOrThrow()).id;
        await this.transitions.record(tx, {
          objectType: 'ACCOUNT', objectId: accountId, personAccountId: accountId, from: null, to: 'MENUNGGU_OTP',
          code: 'T-ACC-01', action: 'ACCOUNT_CREATED', actor: { accountId, role: 'PUBLIK' }, requestId,
        });
      }
      await tx.insertInto('consents').values({ account_id: accountId, consent_version: dto.consentVersion }).onConflict((oc) => oc.columns(['account_id', 'consent_version']).doNothing()).execute();
      const otp = await this.createOtp(tx, phone, 'REGISTRASI', accountId, ip);
      return { ...otp, maskedPhone: maskPhone(phone) };
    });
  }

  async verifyOtp(challengeId: string, code: string, requestId: string) {
    return this.database.transaction(async (tx) => {
      const ch = await this.consumeOtp(tx, challengeId, code, ['REGISTRASI']);
      const acc = await tx.selectFrom('accounts').select(['id', 'status', 'account_type']).where('id', '=', ch.account_id!).forUpdate().executeTakeFirstOrThrow();
      if (acc.status !== 'MENUNGGU_OTP') throw new AppError('ALREADY_DECIDED', 'Akun sudah aktif. Silakan masuk.');
      await tx.updateTable('accounts').set({ status: 'AKTIF', version: sql`version + 1` }).where('id', '=', acc.id).execute();
      await this.transitions.record(tx, {
        objectType: 'ACCOUNT', objectId: acc.id, personAccountId: acc.id, from: 'MENUNGGU_OTP', to: 'AKTIF',
        code: 'T-ACC-02', action: 'ACCOUNT_ACTIVATED', actor: { accountId: acc.id, role: 'PUBLIK' }, requestId,
      });
      const session = await this.sessions.issue(tx, acc.id, acc.account_type, null, null);
      return { ...session, roles: [] as ActiveRole[], activeRole: null, stepUpRequired: false, stepUpChallengeId: null };
    });
  }

  // ------------------------------------------------------------------ Login
  async login(dto: LoginDto, ip: string, requestId: string): Promise<LoginResult> {
    const phone = normalizePhone(dto.phone);
    const ipKey = this.crypto.sha256(ip).toString('hex').slice(0, 32);
    await this.rate.hit(`login:ip:${ipKey}`, 15 * MINUTE, 50);
    if (!phone) throw new AppError('INVALID_CREDENTIALS');
    const phoneHmac = this.crypto.hmac(phone);
    await this.rate.hit(`login:phone:${phoneHmac.toString('hex')}`, 15 * MINUTE, 20);
    const now = this.clock.now();

    const outcome = await this.database.transaction(async (tx) => {
      const acc = await tx.selectFrom('accounts').selectAll().where('phone_hmac', '=', phoneHmac).where('status', '<>', 'DIHAPUS').forUpdate().executeTakeFirst();
      if (!acc || !acc.password_hash) {
        await argon2.hash('dummy-password-timing', { type: argon2.argon2id, memoryCost: 8192, timeCost: 2 }); // samakan waktu respons
        return { error: new AppError('INVALID_CREDENTIALS') };
      }
      if (acc.status === 'TERKUNCI_SEMENTARA') {
        if (acc.locked_until && acc.locked_until > now) {
          return { error: new AppError('ACCOUNT_LOCKED', undefined, { lockedUntil: acc.locked_until.toISOString() }) };
        }
        await tx.updateTable('accounts').set({ status: 'AKTIF', locked_until: null, failed_login_count: 0 }).where('id', '=', acc.id).execute();
        await this.transitions.record(tx, {
          objectType: 'ACCOUNT', objectId: acc.id, personAccountId: acc.id, from: 'TERKUNCI_SEMENTARA', to: 'AKTIF',
          code: 'T-ACC-04', action: 'ACCOUNT_UNLOCKED', actor: SYSTEM_ACTOR, requestId,
        });
        acc.status = 'AKTIF';
        acc.failed_login_count = 0;
      }
      const ok = await argon2.verify(acc.password_hash, dto.password);
      if (!ok) {
        const failures = acc.failed_login_count + 1;
        if (failures >= MAX_LOGIN_FAILURES && acc.status === 'AKTIF') {
          await tx.updateTable('accounts').set({ failed_login_count: failures, status: 'TERKUNCI_SEMENTARA', locked_until: addMs(now, LOCK_MS) }).where('id', '=', acc.id).execute();
          await this.transitions.record(tx, {
            objectType: 'ACCOUNT', objectId: acc.id, personAccountId: acc.id, from: 'AKTIF', to: 'TERKUNCI_SEMENTARA',
            code: 'T-ACC-03', action: 'ACCOUNT_LOCKED', actor: SYSTEM_ACTOR, requestId,
          });
        } else {
          await tx.updateTable('accounts').set({ failed_login_count: failures }).where('id', '=', acc.id).execute();
        }
        await this.audit.record(tx, { actor: SYSTEM_ACTOR, action: 'LOGIN_FAILED', objectType: 'ACCOUNT', personAccountId: acc.id, requestId });
        return { error: new AppError('INVALID_CREDENTIALS') };
      }
      if (acc.status === 'MENUNGGU_OTP') return { error: new AppError('FORBIDDEN', 'Akun belum diverifikasi OTP. Selesaikan registrasi.') };
      if (!['AKTIF', 'DALAM_PENGHAPUSAN'].includes(acc.status)) return { error: new AppError('FORBIDDEN', 'Akun tidak aktif. Hubungi Admin.') };
      if (acc.failed_login_count > 0) await tx.updateTable('accounts').set({ failed_login_count: 0 }).where('id', '=', acc.id).execute();

      const probe = await this.sessions.buildActor(tx, acc.id, acc.account_type, '', null, null, 'bearer');
      const defaultRole: ActiveRole | null = acc.account_type === 'ADMIN' ? (probe.roles.includes('ADMIN') ? 'ADMIN' : null) : (probe.roles[0] ?? null);
      if (acc.account_type === 'ADMIN' && !probe.admin) return { error: new AppError('FORBIDDEN', 'Akun Admin tidak aktif.') };
      const session = await this.sessions.issue(tx, acc.id, acc.account_type, defaultRole, probe.membership?.id ?? null);
      await this.audit.record(tx, { actor: { accountId: acc.id, role: acc.account_type === 'ADMIN' ? 'ADMIN' : 'PUBLIK' }, action: 'LOGIN_SUCCESS', objectType: 'ACCOUNT', personAccountId: acc.id, requestId });
      let stepUpChallengeId: string | null = null;
      const stepUpRequired = acc.account_type === 'ADMIN' && this.env.ADMIN_STEP_UP_REQUIRED;
      if (stepUpRequired) {
        stepUpChallengeId = (await this.createOtp(tx, phone, 'STEP_UP_ADMIN', acc.id, ip)).otpChallengeId;
      }
      return { result: { ...session, roles: probe.roles, activeRole: defaultRole, stepUpRequired, stepUpChallengeId } };
    });
    if ('error' in outcome && outcome.error) throw outcome.error;
    return (outcome as { result: LoginResult }).result;
  }

  async logout(actor: Actor): Promise<void> {
    await this.sessions.revoke(this.db, actor.sessionId);
  }

  async stepUpRequest(actor: Actor, ip: string) {
    const acc = await this.db.selectFrom('accounts').select('phone_enc').where('id', '=', actor.accountId).executeTakeFirstOrThrow();
    const phone = this.crypto.decrypt(acc.phone_enc)!;
    return this.createOtp(this.db, phone, actor.accountType === 'ADMIN' ? 'STEP_UP_ADMIN' : 'STEP_UP_CP', actor.accountId, ip);
  }

  /** Step-up OTP: token sesi dirotasi (keamanan §2.3). */
  async stepUp(actor: Actor, challengeId: string, code: string, requestId: string) {
    return this.database.transaction(async (tx) => {
      const ch = await this.consumeOtp(tx, challengeId, code, ['STEP_UP_ADMIN', 'STEP_UP_CP']);
      if (ch.account_id !== actor.accountId) throw new AppError('OTP_INVALID');
      const old = await tx.selectFrom('sessions').select(['active_role', 'active_membership_id']).where('id', '=', actor.sessionId).executeTakeFirstOrThrow();
      await this.sessions.revoke(tx, actor.sessionId);
      const session = await this.sessions.issue(tx, actor.accountId, actor.accountType, old.active_role, old.active_membership_id);
      await tx.updateTable('sessions').set({ step_up_at: this.clock.now() }).where('id', '=', session.sessionId).execute();
      await this.audit.record(tx, { actor: auditActorOf(actor), action: 'STEP_UP_SUCCESS', objectType: 'ACCOUNT', personAccountId: actor.accountId, requestId });
      return { ...session, stepUpAt: this.clock.now() };
    });
  }

  // ------------------------------------------------------------------ Reset sandi
  async passwordResetRequest(rawPhone: string, ip: string) {
    const phone = this.phoneOrThrow(rawPhone);
    const acc = await this.db.selectFrom('accounts').select(['id', 'status']).where('phone_hmac', '=', this.crypto.hmac(phone)).where('status', 'not in', ['DIHAPUS', 'MENUNGGU_OTP']).executeTakeFirst();
    // Respons selalu sama (tidak membocorkan keberadaan akun). Tanpa akun: tantangan dibuat tanpa dikirim.
    const otp = await this.createOtp(this.db, phone, 'RESET_SANDI', acc?.id ?? null, ip, null, Boolean(acc));
    return { otpChallengeId: otp.otpChallengeId, expiresAt: otp.expiresAt, resendAvailableAt: otp.resendAvailableAt };
  }

  async passwordResetConfirm(challengeId: string, code: string, newPassword: string, requestId: string): Promise<void> {
    this.assertPasswordPolicy(newPassword);
    const hash = await this.hashPassword(newPassword);
    await this.database.transaction(async (tx) => {
      const ch = await this.consumeOtp(tx, challengeId, code, ['RESET_SANDI']);
      if (!ch.account_id) throw new AppError('OTP_INVALID');
      const acc = await tx.selectFrom('accounts').select(['id', 'status']).where('id', '=', ch.account_id).forUpdate().executeTakeFirstOrThrow();
      await tx.updateTable('accounts').set({ password_hash: hash, failed_login_count: 0, locked_until: null, status: acc.status === 'TERKUNCI_SEMENTARA' ? 'AKTIF' : acc.status }).where('id', '=', acc.id).execute();
      if (acc.status === 'TERKUNCI_SEMENTARA') {
        await this.transitions.record(tx, { objectType: 'ACCOUNT', objectId: acc.id, personAccountId: acc.id, from: 'TERKUNCI_SEMENTARA', to: 'AKTIF', code: 'T-ACC-04', action: 'ACCOUNT_UNLOCKED', actor: SYSTEM_ACTOR, requestId });
      }
      await this.sessions.revokeAllForAccount(tx, acc.id);
      await this.audit.record(tx, { actor: { accountId: acc.id, role: 'PUBLIK' }, action: 'PASSWORD_RESET', objectType: 'ACCOUNT', personAccountId: acc.id, requestId });
    });
  }

  // ------------------------------------------------------------------ Profil saya
  async me(actor: Actor) {
    const acc = await this.db
      .selectFrom('accounts')
      .leftJoin('districts', 'districts.id', 'accounts.district_id')
      .select(['accounts.id', 'accounts.name', 'accounts.phone_enc', 'accounts.email_enc', 'accounts.account_type', 'accounts.status', 'accounts.district_id', 'districts.name as district_name', 'accounts.text_scale', 'accounts.deletion_scheduled_for', 'accounts.created_at', 'accounts.version'])
      .where('accounts.id', '=', actor.accountId)
      .executeTakeFirstOrThrow();
    let organization: { id: string; name: string; status: string } | null = null;
    if (actor.membership) {
      const o = await this.db.selectFrom('organizations').select(['id', 'name', 'status']).where('id', '=', actor.membership.organizationId).executeTakeFirstOrThrow();
      organization = o;
    }
    const consent = await this.db.selectFrom('consents').select(['consent_version', 'accepted_at']).where('account_id', '=', actor.accountId).orderBy('accepted_at', 'desc').executeTakeFirst();
    return {
      id: acc.id,
      name: acc.name,
      phone: this.crypto.decrypt(acc.phone_enc),
      email: this.crypto.decrypt(acc.email_enc),
      accountType: acc.account_type,
      status: acc.status,
      district: acc.district_id ? { id: acc.district_id, name: acc.district_name } : null,
      textScale: acc.text_scale,
      deletionScheduledFor: acc.deletion_scheduled_for,
      createdAt: acc.created_at,
      version: acc.version,
      roles: actor.roles,
      activeRole: actor.activeRole,
      stepUpSatisfied: actor.stepUpSatisfied,
      donor: actor.donor ? { verificationStatus: actor.donor.status, isAnonymous: actor.donor.isAnonymous, displayName: actor.donor.displayName } : null,
      cpMembership: actor.membership
        ? { id: actor.membership.id, role: actor.membership.role, status: actor.membership.status, permissions: actor.membership.role === 'PRIMARY' ? ['KELOLA_PENGAJUAN', 'KELOLA_PENERIMAAN', 'SETUJUI_ONGKIR'] : actor.membership.permissions, organization }
        : null,
      admin: actor.admin ? { permissions: actor.admin.permissions } : null,
      consent: consent ? { version: consent.consent_version, acceptedAt: consent.accepted_at, currentVersion: this.env.CONSENT_VERSION } : null,
    };
  }

  async setActiveRole(actor: Actor, role: ActiveRole) {
    if (!actor.roles.includes(role)) throw new AppError('FORBIDDEN', 'Anda tidak memiliki peran tersebut.');
    await this.db.updateTable('sessions').set({ active_role: role, active_membership_id: role === 'CP' ? (actor.membership?.id ?? null) : null }).where('id', '=', actor.sessionId).execute();
    return { activeRole: role, roles: actor.roles };
  }

  async updateMe(actor: Actor, dto: UpdateMeDto, requestId: string) {
    if (dto.districtId) {
      const d = await this.db.selectFrom('districts').select('id').where('id', '=', dto.districtId).executeTakeFirst();
      if (!d) throw new AppError('VALIDATION_ERROR', undefined, [{ field: 'districtId', message: 'kecamatan tidak dikenal' }]);
    }
    return this.database.transaction(async (tx) => {
      const before = await tx.selectFrom('accounts').select(['name', 'district_id', 'text_scale']).where('id', '=', actor.accountId).forUpdate().executeTakeFirstOrThrow();
      const set: Record<string, unknown> = {};
      const changes: { field: string; old: unknown; new: unknown }[] = [];
      if (dto.name !== undefined && dto.name !== before.name) { set.name = dto.name.trim(); changes.push({ field: 'name', old: before.name, new: dto.name }); }
      if (dto.districtId !== undefined && dto.districtId !== before.district_id) { set.district_id = dto.districtId; changes.push({ field: 'districtId', old: before.district_id, new: dto.districtId }); }
      if (dto.textScale !== undefined) set.text_scale = dto.textScale;
      if (dto.email !== undefined) { set.email_enc = this.crypto.encrypt(dto.email.toLowerCase()); changes.push({ field: 'email', old: '[terenkripsi]', new: '[terenkripsi]' }); }
      if (Object.keys(set).length) {
        await tx.updateTable('accounts').set({ ...set, version: sql`version + 1` }).where('id', '=', actor.accountId).execute();
        if (changes.length) {
          await this.audit.record(tx, { actor: auditActorOf(actor), action: 'PROFILE_UPDATED', objectType: 'ACCOUNT', personAccountId: actor.accountId, requestId, change: { fieldChanges: changes, subjectAccountIds: [actor.accountId] } });
        }
      }
      return { updated: Object.keys(set) };
    });
  }

  async consents(actor: Actor) {
    const rows = await this.db.selectFrom('consents').select(['consent_version', 'accepted_at']).where('account_id', '=', actor.accountId).orderBy('accepted_at', 'desc').execute();
    return { currentVersion: this.env.CONSENT_VERSION, accepted: rows.map((r) => ({ version: r.consent_version, acceptedAt: r.accepted_at })) };
  }

  async acceptConsent(actor: Actor, version: string, requestId: string): Promise<void> {
    if (version !== this.env.CONSENT_VERSION) throw new AppError('VALIDATION_ERROR', 'Versi persetujuan tidak berlaku.');
    await this.database.transaction(async (tx) => {
      await tx.insertInto('consents').values({ account_id: actor.accountId, consent_version: version }).onConflict((oc) => oc.columns(['account_id', 'consent_version']).doNothing()).execute();
      await this.audit.record(tx, { actor: auditActorOf(actor), action: 'CONSENT_ACCEPTED', objectType: 'ACCOUNT', personAccountId: actor.accountId, requestId, reasonCode: version });
    });
  }

  async phoneChangeRequest(actor: Actor, newPhoneRaw: string, ip: string) {
    const newPhone = this.phoneOrThrow(newPhoneRaw, 'newPhone');
    const exists = await this.db.selectFrom('accounts').select('id').where('phone_hmac', '=', this.crypto.hmac(newPhone)).where('status', '<>', 'DIHAPUS').executeTakeFirst();
    if (exists) throw new AppError('DUPLICATE', 'Nomor sudah dipakai akun lain.');
    const otp = await this.createOtp(this.db, newPhone, 'GANTI_NOMOR', actor.accountId, ip, { newPhoneEnc: this.crypto.encrypt(newPhone).toString('base64') });
    return { otpChallengeId: otp.otpChallengeId, expiresAt: otp.expiresAt, maskedPhone: maskPhone(newPhone) };
  }

  async phoneChangeConfirm(actor: Actor, challengeId: string, code: string, requestId: string): Promise<void> {
    await this.database.transaction(async (tx) => {
      const ch = await this.consumeOtp(tx, challengeId, code, ['GANTI_NOMOR']);
      if (ch.account_id !== actor.accountId) throw new AppError('OTP_INVALID');
      const newPhone = this.crypto.decrypt(Buffer.from((ch.payload as any).newPhoneEnc, 'base64'))!;
      await tx.updateTable('accounts').set({ phone_enc: this.crypto.encrypt(newPhone), phone_hmac: this.crypto.hmac(newPhone), version: sql`version + 1` }).where('id', '=', actor.accountId).execute();
      await this.sessions.revokeAllForAccount(tx, actor.accountId, actor.sessionId);
      await this.audit.record(tx, { actor: auditActorOf(actor), action: 'PHONE_CHANGED', objectType: 'ACCOUNT', personAccountId: actor.accountId, requestId });
    });
  }

  async fileAccessHistory(actor: Actor) {
    const pseudo = await this.audit.pseudonymOf(this.db, actor.accountId);
    void pseudo;
    const rows = await this.db
      .selectFrom('audit_log')
      .innerJoin('files', (j) => j.onRef('files.id', '=', 'audit_log.object_ref'))
      .select(['audit_log.at', 'audit_log.actor_role', 'audit_log.reason_code', 'files.kind'])
      .where('audit_log.action_code', '=', 'FILE_ACCESSED')
      .where('files.owner_account_id', '=', actor.accountId)
      .orderBy('audit_log.id', 'desc')
      .limit(50)
      .execute();
    // Identitas Admin tidak ditampilkan (FR-069).
    return rows.map((r) => ({ at: r.at, accessorRole: r.actor_role === 'ADMIN' ? 'Admin' : 'Pemilik', purposeCategory: r.reason_code, fileKind: r.kind }));
  }
}
