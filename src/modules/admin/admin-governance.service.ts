import { Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { AppError, notFound } from '../../common/errors/app-error';
import type { Actor } from '../../common/request-context';
import { DatabaseService, Db, Tx } from '../../database/database.service';
import type { AdminPermission } from '../../database/db.types';
import { Clock, DAY, addMs } from '../../infrastructure/clock/clock';
import { CryptoService, maskPhone, normalizePhone } from '../../infrastructure/crypto/crypto.service';
import { AuditService, SYSTEM_ACTOR, auditActorOf } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import { SessionService } from '../auth/session.service';
import { TransitionsService } from '../platform/transitions.service';
import type { CreateAdminRequestDto } from './admin.dto';

const MIN_KELOLA_ADMIN = 2;

/**
 * Tata kelola Admin (FR-131, keamanan §6): bootstrap 2 Admin via CLI (tanpa endpoint HTTP),
 * permintaan dua Admin (pengaju ≠ penyetuju, dijaga CHECK DB), minimal 2 Admin KELOLA_ADMIN aktif.
 */
@Injectable()
export class AdminGovernanceService {
  constructor(
    private readonly database: DatabaseService,
    private readonly crypto: CryptoService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly transitions: TransitionsService,
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
  ) {}

  get db(): Db {
    return this.database.db;
  }

  // ------------------------------------------------------------------ Bootstrap (CLI saja)
  async bootstrap(admins: { name: string; phone: string }[], opts: { devPassword?: string } = {}) {
    if (admins.length !== 2) throw new Error('Bootstrap wajib membuat tepat 2 Admin.');
    const phones = admins.map((a) => normalizePhone(a.phone));
    if (phones.some((p) => !p) || phones[0] === phones[1]) throw new Error('No. WA kedua Admin harus valid dan berbeda.');
    const devHash = opts.devPassword ? await this.auth.hashPassword(opts.devPassword) : null;
    return this.database.transaction(async (tx) => {
      const sb = await tx.selectFrom('system_bootstrap').selectAll().where('id', '=', 1).forUpdate().executeTakeFirstOrThrow();
      if (sb.bootstrap_locked) throw new Error('Bootstrap sudah terkunci. Gunakan prosedur break-glass (PD-03).');
      const created: { accountId: string; maskedPhone: string | null; activationChallengeId: string | null }[] = [];
      for (let i = 0; i < 2; i++) {
        const phone = phones[i]!;
        const exists = await tx.selectFrom('accounts').select('id').where('phone_hmac', '=', this.crypto.hmac(phone)).where('status', '<>', 'DIHAPUS').executeTakeFirst();
        if (exists) throw new Error(`No. WA Admin ${i + 1} sudah dipakai akun lain.`);
        const acc = await tx
          .insertInto('accounts')
          .values({ account_type: 'ADMIN', name: admins[i].name, phone_enc: this.crypto.encrypt(phone), phone_hmac: this.crypto.hmac(phone), status: 'AKTIF', password_hash: devHash })
          .returning('id')
          .executeTakeFirstOrThrow();
        await tx.insertInto('admin_profiles').values({ account_id: acc.id, status: 'AKTIF', created_via: 'BOOTSTRAP' }).execute();
        await tx.insertInto('admin_permissions').values({ admin_id: acc.id, permission: 'KELOLA_ADMIN' }).execute();
        await this.audit.record(tx, { actor: SYSTEM_ACTOR, action: 'ADMIN_BOOTSTRAPPED', objectType: 'ADMIN', personAccountId: acc.id, reasonCode: 'CLI_BOOTSTRAP' });
        let challenge: string | null = null;
        if (!devHash) challenge = (await this.auth.createOtp(tx, phone, 'AKTIVASI_ADMIN', acc.id, 'cli')).otpChallengeId;
        created.push({ accountId: acc.id, maskedPhone: maskPhone(phone), activationChallengeId: challenge });
      }
      await tx.updateTable('system_bootstrap').set({ bootstrap_locked: true, locked_at: this.clock.now(), admins_created: 2 }).where('id', '=', 1).execute();
      return created;
    });
  }

  /** Aktivasi Admin: OTP ke nomor Admin sendiri lalu tetapkan sandi (operator tidak pernah tahu sandi). */
  async activate(challengeId: string, code: string, newPassword: string, requestId: string): Promise<void> {
    const hash = await this.auth.hashPassword(newPassword);
    await this.database.transaction(async (tx) => {
      const ch = await this.auth.consumeOtp(tx, challengeId, code, ['AKTIVASI_ADMIN']);
      const acc = await tx.selectFrom('accounts').select(['id', 'account_type', 'password_hash']).where('id', '=', ch.account_id!).forUpdate().executeTakeFirstOrThrow();
      if (acc.account_type !== 'ADMIN') throw new AppError('OTP_INVALID');
      await tx.updateTable('accounts').set({ password_hash: hash }).where('id', '=', acc.id).execute();
      await this.audit.record(tx, { actor: { accountId: acc.id, role: 'ADMIN' }, action: 'ADMIN_ACTIVATED', objectType: 'ADMIN', personAccountId: acc.id, requestId });
    });
  }

  // ------------------------------------------------------------------ Permintaan dua Admin
  private async countKelolaAdmin(tx: Tx): Promise<number> {
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM admin_permissions p JOIN admin_profiles a ON a.account_id = p.admin_id
      WHERE p.permission = 'KELOLA_ADMIN' AND a.status = 'AKTIF'`.execute(tx);
    return rows[0].n;
  }

  async createRequest(actor: Actor, dto: CreateAdminRequestDto, requestId: string) {
    let payload: Record<string, unknown> = {};
    if (dto.type === 'BUAT_ADMIN') {
      if (!dto.newAdmin) throw new AppError('VALIDATION_ERROR', undefined, [{ field: 'newAdmin', message: 'wajib untuk BUAT_ADMIN' }]);
      const phone = normalizePhone(dto.newAdmin.phone);
      if (!phone) throw new AppError('VALIDATION_ERROR', undefined, [{ field: 'newAdmin.phone', message: 'No. WA tidak valid' }]);
      // Payload tanpa No. WA mentah (Task 04 §3.1): nomor terenkripsi + HMAC.
      payload = { name: dto.newAdmin.name, phoneEnc: this.crypto.encrypt(phone).toString('base64'), phoneHmac: this.crypto.hmac(phone).toString('hex'), maskedPhone: maskPhone(phone) };
    } else {
      if (!dto.targetAdminId) throw new AppError('VALIDATION_ERROR', undefined, [{ field: 'targetAdminId', message: 'wajib' }]);
      if (dto.targetAdminId === actor.accountId) throw new AppError('FORBIDDEN', 'Admin tidak dapat mengajukan perubahan untuk dirinya sendiri.');
      if (dto.type !== 'NONAKTIFKAN_ADMIN' && !dto.permission) throw new AppError('VALIDATION_ERROR', undefined, [{ field: 'permission', message: 'wajib' }]);
      payload = { permission: dto.permission ?? null };
    }
    return this.database.transaction(async (tx) => {
      if (dto.targetAdminId) {
        const t = await tx.selectFrom('admin_profiles').select('account_id').where('account_id', '=', dto.targetAdminId).executeTakeFirst();
        if (!t) throw notFound('Admin');
      }
      const row = await tx
        .insertInto('admin_requests')
        .values({ type: dto.type, target_admin_id: dto.targetAdminId ?? null, payload: JSON.stringify(payload), requested_by: actor.accountId, expires_at: addMs(this.clock.now(), 7 * DAY) })
        .returning(['id', 'status', 'expires_at', 'version'])
        .executeTakeFirstOrThrow();
      await this.transitions.record(tx, { objectType: 'ADMIN_REQUEST', objectId: row.id, from: null, to: 'MENUNGGU_PERSETUJUAN', code: 'T-ADM-01', action: 'ADMIN_REQUESTED', actor: auditActorOf(actor), reasonCode: dto.type, requestId });
      return { id: row.id, type: dto.type, status: row.status, expiresAt: row.expires_at, version: row.version };
    });
  }

  async listRequests(status?: string) {
    let q = this.db
      .selectFrom('admin_requests')
      .innerJoin('accounts as req', 'req.id', 'admin_requests.requested_by')
      .leftJoin('accounts as tgt', 'tgt.id', 'admin_requests.target_admin_id')
      .select(['admin_requests.id', 'admin_requests.type', 'admin_requests.status', 'admin_requests.payload', 'admin_requests.created_at', 'admin_requests.expires_at', 'admin_requests.decided_at', 'admin_requests.version', 'req.name as requested_by_name', 'admin_requests.requested_by', 'tgt.name as target_name', 'admin_requests.target_admin_id'])
      .orderBy('admin_requests.created_at', 'desc')
      .limit(100);
    if (status) q = q.where('admin_requests.status', '=', status as any);
    const rows = await q.execute();
    return rows.map((r) => {
      const p = r.payload as Record<string, unknown>;
      return {
        id: r.id, type: r.type, status: r.status, createdAt: r.created_at, expiresAt: r.expires_at, decidedAt: r.decided_at, version: r.version,
        requestedBy: { id: r.requested_by, name: r.requested_by_name },
        target: r.target_admin_id ? { id: r.target_admin_id, name: r.target_name } : null,
        permission: (p.permission as string) ?? null,
        newAdmin: p.name ? { name: p.name, maskedPhone: p.maskedPhone } : null,
      };
    });
  }

  async decide(actor: Actor, id: string, approve: boolean, ip: string, requestId: string) {
    return this.database.transaction(async (tx) => {
      const r = await tx.selectFrom('admin_requests').selectAll().where('id', '=', id).forUpdate().executeTakeFirst();
      if (!r) throw notFound('Permintaan');
      if (r.status !== 'MENUNGGU_PERSETUJUAN') throw new AppError('ALREADY_DECIDED');
      if (r.requested_by === actor.accountId) throw new AppError('FORBIDDEN', 'Permintaan harus diputus Admin lain (empat mata).');
      if (r.target_admin_id === actor.accountId) throw new AppError('CONFLICT_OF_INTEREST');
      if (r.expires_at <= this.clock.now()) throw new AppError('DEADLINE_PASSED');
      const p = r.payload as Record<string, any>;
      let createdAdmin: { accountId: string; activationChallengeId: string } | null = null;
      if (approve) {
        if (r.type === 'BUAT_ADMIN') {
          const phone = this.crypto.decrypt(Buffer.from(p.phoneEnc, 'base64'))!;
          const exists = await tx.selectFrom('accounts').select('id').where('phone_hmac', '=', this.crypto.hmac(phone)).where('status', '<>', 'DIHAPUS').executeTakeFirst();
          if (exists) throw new AppError('DUPLICATE', 'No. WA sudah dipakai akun lain. Admin harus memakai akun terpisah (BR-29).');
          const acc = await tx.insertInto('accounts').values({ account_type: 'ADMIN', name: p.name, phone_enc: this.crypto.encrypt(phone), phone_hmac: this.crypto.hmac(phone), status: 'AKTIF' }).returning('id').executeTakeFirstOrThrow();
          await tx.insertInto('admin_profiles').values({ account_id: acc.id, status: 'AKTIF', created_via: 'PERSETUJUAN' }).execute();
          const otp = await this.auth.createOtp(tx, phone, 'AKTIVASI_ADMIN', acc.id, ip);
          createdAdmin = { accountId: acc.id, activationChallengeId: otp.otpChallengeId };
        } else if (r.type === 'BERI_IZIN') {
          await tx.insertInto('admin_permissions').values({ admin_id: r.target_admin_id!, permission: p.permission as AdminPermission, granted_via_request_id: r.id }).onConflict((oc) => oc.columns(['admin_id', 'permission']).doNothing()).execute();
        } else if (r.type === 'CABUT_IZIN') {
          await tx.deleteFrom('admin_permissions').where('admin_id', '=', r.target_admin_id!).where('permission', '=', p.permission as AdminPermission).execute();
          if ((await this.countKelolaAdmin(tx)) < MIN_KELOLA_ADMIN) throw new AppError('MIN_ADMINS_REQUIRED');
        } else if (r.type === 'NONAKTIFKAN_ADMIN') {
          await tx.updateTable('admin_profiles').set({ status: 'NONAKTIF' }).where('account_id', '=', r.target_admin_id!).execute();
          if ((await this.countKelolaAdmin(tx)) < MIN_KELOLA_ADMIN) throw new AppError('MIN_ADMINS_REQUIRED');
          await this.sessions.revokeAllForAccount(tx, r.target_admin_id!);
        }
      }
      const to = approve ? 'DISETUJUI' : 'DITOLAK';
      await tx.updateTable('admin_requests').set({ status: to, decided_by: actor.accountId, decided_at: this.clock.now(), version: sql`version + 1` }).where('id', '=', r.id).execute();
      await this.transitions.record(tx, { objectType: 'ADMIN_REQUEST', objectId: r.id, from: 'MENUNGGU_PERSETUJUAN', to, code: 'T-ADM-02', action: approve ? 'ADMIN_APPROVED' : 'ADMIN_REJECTED', actor: auditActorOf(actor), reasonCode: r.type, requestId });
      return { id: r.id, status: to, createdAdmin };
    });
  }

  /** Cabut izin langsung (mengurangi hak, aman tanpa empat mata) — tetap menjaga minimal 2 KELOLA_ADMIN. */
  async revokeNow(actor: Actor, adminId: string, permission: AdminPermission, reasonCode: string, requestId: string) {
    return this.database.transaction(async (tx) => {
      const del = await tx.deleteFrom('admin_permissions').where('admin_id', '=', adminId).where('permission', '=', permission).returning('permission').executeTakeFirst();
      if (!del) throw notFound('Izin');
      if ((await this.countKelolaAdmin(tx)) < MIN_KELOLA_ADMIN) throw new AppError('MIN_ADMINS_REQUIRED');
      await this.audit.record(tx, { actor: auditActorOf(actor), action: 'ADMIN_PERMISSION_REVOKED', objectType: 'ADMIN', personAccountId: adminId, reasonCode, requestId });
      return { adminId, permission, revoked: true };
    });
  }

  async listAdmins() {
    const rows = await this.db
      .selectFrom('admin_profiles')
      .innerJoin('accounts', 'accounts.id', 'admin_profiles.account_id')
      .select(['accounts.id', 'accounts.name', 'admin_profiles.status', 'admin_profiles.created_via', 'admin_profiles.created_at', 'accounts.password_hash'])
      .orderBy('admin_profiles.created_at')
      .execute();
    const perms = await this.db.selectFrom('admin_permissions').select(['admin_id', 'permission']).execute();
    return rows.map((r) => ({
      id: r.id, name: r.name, status: r.status, createdVia: r.created_via, createdAt: r.created_at, activated: r.password_hash !== null,
      permissions: perms.filter((p) => p.admin_id === r.id).map((p) => p.permission),
    }));
  }

  async declareConflict(actor: Actor, subjectType: string, subjectId: string, requestId: string) {
    return this.database.transaction(async (tx) => {
      const row = await tx.insertInto('admin_conflict_declarations').values({ admin_id: actor.accountId, subject_type: subjectType, subject_id: subjectId }).returning(['id', 'declared_at']).executeTakeFirstOrThrow();
      await this.audit.record(tx, { actor: auditActorOf(actor), action: 'ADMIN_CONFLICT_DECLARED', objectType: subjectType, objectId: subjectId, requestId });
      return { id: row.id, subjectType, subjectId, declaredAt: row.declared_at };
    });
  }
}
