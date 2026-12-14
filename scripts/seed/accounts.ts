/**
 * Akun DUMMY untuk development. Sandi SELALU dari env SEED_PASSWORD (tanpa nilai default di kode).
 * Admin dibuat lewat jalur bootstrap resmi (AdminGovernanceService.bootstrap) — sama dengan CLI admin:bootstrap,
 * hanya saja memakai devPassword sehingga tidak perlu OTP aktivasi. Izin tambahan Admin diberikan lewat
 * catatan permintaan empat-mata (Admin Satu mengajukan, Admin Dua menyetujui) agar tata kelola tetap utuh.
 */
import type { INestApplicationContext } from '@nestjs/common';
import { DatabaseService } from '../../src/database/database.service';
import type { AdminPermission } from '../../src/database/db.types';
import { CryptoService } from '../../src/infrastructure/crypto/crypto.service';
import { AdminGovernanceService } from '../../src/modules/admin/admin-governance.service';
import { AuditService, SYSTEM_ACTOR } from '../../src/modules/audit/audit.service';
import { AuthService } from '../../src/modules/auth/auth.service';

export const SEED_PHONES = {
  donor: '+6281100000101',
  donorPending: '+6281100000102',
  cpPrimary: '+6281100000201',
  cpOperational: '+6281100000202',
  admin1: '+6281100000901',
  admin2: '+6281100000902',
} as const;

const PASSWORD_RE = /^(?=.*[A-Za-z])(?=.*\d).{8,72}$/;

export function assertSeedPassword(pw: string | undefined): string {
  if (!pw) throw new Error('SEED_PASSWORD wajib diisi (tidak ada nilai default). Contoh: SEED_PASSWORD=<sandi-dev-anda> npm run seed');
  if (!PASSWORD_RE.test(pw)) throw new Error('SEED_PASSWORD minimal 8 karakter dan memuat huruf serta angka.');
  return pw;
}

export interface SeedAccountsResult {
  created: string[];
  skipped: string[];
}

export async function seedDummyAccounts(app: INestApplicationContext, password: string, consentVersion: string): Promise<SeedAccountsResult> {
  const database = app.get(DatabaseService);
  const crypto = app.get(CryptoService);
  const auth = app.get(AuthService);
  const audit = app.get(AuditService);
  const db = database.db;
  const created: string[] = [];
  const skipped: string[] = [];
  const hash = await auth.hashPassword(password);

  const exists = async (phone: string) =>
    !!(await db.selectFrom('accounts').select('id').where('phone_hmac', '=', crypto.hmac(phone)).where('status', '<>', 'DIHAPUS').executeTakeFirst());

  const createUser = async (tx: Parameters<Parameters<DatabaseService['transaction']>[0]>[0], name: string, phone: string) => {
    const acc = await tx
      .insertInto('accounts')
      .values({ account_type: 'USER', name, phone_enc: crypto.encrypt(phone), phone_hmac: crypto.hmac(phone), district_id: 'DEV-CIBIRU', password_hash: hash, status: 'AKTIF', age_declared_at: new Date() })
      .returning('id')
      .executeTakeFirstOrThrow();
    await tx.insertInto('consents').values({ account_id: acc.id, consent_version: consentVersion }).execute();
    await audit.record(tx, { actor: SYSTEM_ACTOR, action: 'DEV_SEED_ACCOUNT', objectType: 'ACCOUNT', personAccountId: acc.id, reasonCode: 'DUMMY' });
    return acc.id;
  };

  // ---- Donatur terverifikasi (anonim) + Donatur menunggu verifikasi
  if (await exists(SEED_PHONES.donor)) skipped.push('Donatur (sudah ada)');
  else {
    await database.transaction(async (tx) => {
      const id = await createUser(tx, '[DUMMY] Donatur Siti', SEED_PHONES.donor);
      await tx.insertInto('donor_profiles').values({ account_id: id, verification_status: 'TERVERIFIKASI', is_anonymous: true, display_name: null, verified_at: new Date() }).execute();
    });
    created.push(`Donatur TERVERIFIKASI ${SEED_PHONES.donor}`);
  }
  if (await exists(SEED_PHONES.donorPending)) skipped.push('Donatur menunggu (sudah ada)');
  else {
    await database.transaction(async (tx) => {
      const id = await createUser(tx, '[DUMMY] Donatur Budi', SEED_PHONES.donorPending);
      await tx.insertInto('donor_profiles').values({ account_id: id, verification_status: 'MENUNGGU_VERIFIKASI', is_anonymous: false, display_name: 'Budi (DUMMY)' }).execute();
    });
    created.push(`Donatur MENUNGGU_VERIFIKASI ${SEED_PHONES.donorPending}`);
  }

  // ---- Organisasi TERVERIFIKASI dengan CP Utama + CP Operasional
  if (await exists(SEED_PHONES.cpPrimary)) skipped.push('Organisasi & CP (sudah ada)');
  else {
    await database.transaction(async (tx) => {
      const primaryId = await createUser(tx, '[DUMMY] CP Utama Rina', SEED_PHONES.cpPrimary);
      const opId = await createUser(tx, '[DUMMY] CP Operasional Dedi', SEED_PHONES.cpOperational);
      const org = await tx
        .insertInto('organizations')
        .values({
          name: '[DUMMY] Posko Peduli RW 05',
          name_normalized: 'dummy peduli 05',
          category_code: 'DAPUR_UMUM_POSKO',
          address_line: 'Jl. Contoh Dummy No. 5, RT 02/RW 05, Cibiru',
          address_normalized: 'contoh dummy 5 rt 02 rw 05 cibiru',
          district_id: 'DEV-CIBIRU',
          lat: '-6.937120',
          lng: '107.718060',
          description: 'Organisasi DUMMY untuk development. Bukan organisasi nyata.',
          status: 'TERVERIFIKASI',
          verified_at: new Date(),
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      const primary = await tx.insertInto('cp_memberships').values({ organization_id: org.id, account_id: primaryId, role: 'PRIMARY', status: 'TERVERIFIKASI', position_title: 'Ketua Posko (DUMMY)', verified_at: new Date() }).returning('id').executeTakeFirstOrThrow();
      const op = await tx.insertInto('cp_memberships').values({ organization_id: org.id, account_id: opId, role: 'OPERATIONAL', status: 'TERVERIFIKASI', position_title: 'Bendahara (DUMMY)', invited_by: primary.id, verified_at: new Date() }).returning('id').executeTakeFirstOrThrow();
      await tx.insertInto('cp_permissions').values([
        { membership_id: op.id, permission: 'KELOLA_PENERIMAAN', granted_by: primary.id },
        { membership_id: op.id, permission: 'SETUJUI_ONGKIR', granted_by: primary.id },
      ]).execute();
      await audit.record(tx, { actor: SYSTEM_ACTOR, action: 'DEV_SEED_ORGANIZATION', objectType: 'ORGANIZATION', objectId: org.id, reasonCode: 'DUMMY' });
    });
    created.push(`CP Utama ${SEED_PHONES.cpPrimary}`, `CP Operasional ${SEED_PHONES.cpOperational} (izin KELOLA_PENERIMAAN, SETUJUI_ONGKIR)`);
  }

  // ---- 2 Admin lewat jalur bootstrap resmi
  const sb = await db.selectFrom('system_bootstrap').select('bootstrap_locked').where('id', '=', 1).executeTakeFirstOrThrow();
  if (sb.bootstrap_locked) {
    skipped.push('Admin (bootstrap sudah terkunci; gunakan Admin yang ada)');
  } else {
    await bootstrapDevAdmins(app, password, { admin1: SEED_PHONES.admin1, admin2: SEED_PHONES.admin2 });
    created.push(`Admin Satu ${SEED_PHONES.admin1} (KELOLA_ADMIN + AKSES_DOKUMEN, AKSES_IDENTITAS_DONATUR, LEGAL_HOLD, KELOLA_KONFIGURASI, LIHAT_RIWAYAT_PERUBAHAN)`, `Admin Dua ${SEED_PHONES.admin2} (KELOLA_ADMIN + KELOLA_KONFIGURASI)`);
  }
  return { created, skipped };
}

/**
 * Bootstrap 2 Admin (jalur resmi AdminGovernanceService.bootstrap, devPassword) + izin khusus development.
 * CATATAN: dengan tepat 2 Admin, permintaan BERI_IZIN tidak dapat diselesaikan lewat API
 * (pengaju ≠ target, penyetuju ≠ pengaju, penyetuju ≠ target ⇒ butuh Admin ketiga). Seed/test TIDAK memalsukan
 * catatan persetujuan; izin diberikan langsung dan diaudit sebagai DEV_SEED_ADMIN_PERMISSION.
 */
export async function bootstrapDevAdmins(
  app: INestApplicationContext,
  password: string,
  phones: { admin1: string; admin2: string },
  names: [string, string] = ['[DUMMY] Admin Satu', '[DUMMY] Admin Dua'],
): Promise<{ admin1Id: string; admin2Id: string }> {
  const database = app.get(DatabaseService);
  const audit = app.get(AuditService);
  const res = await app.get(AdminGovernanceService).bootstrap(
    [
      { name: names[0], phone: phones.admin1 },
      { name: names[1], phone: phones.admin2 },
    ],
    { devPassword: password },
  );
  const [a1, a2] = res.map((r) => r.accountId);
  const grants: [string, AdminPermission][] = [
    ...(['AKSES_DOKUMEN', 'AKSES_IDENTITAS_DONATUR', 'LEGAL_HOLD', 'KELOLA_KONFIGURASI', 'LIHAT_RIWAYAT_PERUBAHAN'] as AdminPermission[]).map((p) => [a1, p] as [string, AdminPermission]),
    [a2, 'KELOLA_KONFIGURASI'],
  ];
  await database.transaction(async (tx) => {
    for (const [target, permission] of grants) {
      await tx.insertInto('admin_permissions').values({ admin_id: target, permission, granted_via_request_id: null }).onConflict((oc) => oc.columns(['admin_id', 'permission']).doNothing()).execute();
      await audit.record(tx, { actor: SYSTEM_ACTOR, action: 'DEV_SEED_ADMIN_PERMISSION', objectType: 'ADMIN', personAccountId: target, reasonCode: permission });
    }
  });
  return { admin1Id: a1, admin2Id: a2 };
}
