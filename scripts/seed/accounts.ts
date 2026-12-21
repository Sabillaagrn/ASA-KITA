/**
 * Akun contoh untuk development (nama natural; nomor +62811000xxxx khusus seed). Sandi SELALU dari env SEED_PASSWORD (tanpa nilai default di kode).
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

/** Data tambahan agar demo terasa hidup: lebih banyak penerima dan donatur. Semua TERVERIFIKASI kecuali yang ditandai. */
export const EXTRA_DONORS = [
  { phone: '+6281100000103', name: 'Hendra Wijaya', anonymous: false, display: 'Hendra W.', status: 'TERVERIFIKASI', district: 'DEV-ARCAMANIK' },
  { phone: '+6281100000104', name: 'Maya Kartika', anonymous: true, display: null, status: 'TERVERIFIKASI', district: 'DEV-COBLONG' },
  { phone: '+6281100000105', name: 'Rudi Hartono', anonymous: false, display: 'Rudi H.', status: 'MENUNGGU_VERIFIKASI', district: 'DEV-UJUNGBERUNG' },
] as const;

export const EXTRA_ORGS = [
  {
    phone: '+6281100000211', cpName: 'Ustazah Halimah', position: 'Pengasuh panti',
    name: 'Panti Asuhan Nurul Hidayah', category: 'PANTI_ASUHAN', district: 'DEV-ARCAMANIK',
    address: 'Jl. Pacuan Kuda No. 18, RT 03/RW 07, Sukamiskin, Arcamanik', lat: '-6.912410', lng: '107.678230',
    description: 'Mengasuh 42 anak yatim dan dhuafa usia 4–17 tahun. Kebutuhan rutin: perlengkapan sekolah, susu, dan bahan pokok.',
  },
  {
    phone: '+6281100000221', cpName: 'Bapak Sutrisno', position: 'Ketua pengurus',
    name: 'Panti Wreda Kasih Bunda', category: 'PANTI_WREDA', district: 'DEV-UJUNGBERUNG',
    address: 'Jl. Cigending No. 9, RT 01/RW 04, Pasanggrahan, Ujungberung', lat: '-6.905120', lng: '107.698870',
    description: 'Rumah singgah bagi 28 lansia tanpa keluarga. Membutuhkan popok dewasa, selimut, dan makanan lunak.',
  },
  {
    phone: '+6281100000231', cpName: 'Teh Nisa Rahmawati', position: 'Koordinator relawan',
    name: 'Rumah Belajar Pelangi', category: 'PENDIDIKAN_NONFORMAL', district: 'DEV-ANTAPANI',
    address: 'Jl. Purwakarta No. 27, RT 05/RW 02, Antapani Kidul', lat: '-6.914620', lng: '107.662510',
    description: 'Kelas belajar gratis sore hari untuk 60 anak pekerja informal di sekitar Antapani.',
  },
] as const;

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

/**
 * `password` dipakai untuk akun baru. Bila `opts.passwordHash` diberikan (skrip seed:refresh), hash itu dipakai
 * apa adanya — sehingga akun tambahan memakai sandi seed yang sama tanpa skrip perlu mengetahui sandinya.
 */
export async function seedDummyAccounts(app: INestApplicationContext, password: string | null, consentVersion: string, opts: { passwordHash?: string; skipAdmins?: boolean } = {}): Promise<SeedAccountsResult> {
  const database = app.get(DatabaseService);
  const crypto = app.get(CryptoService);
  const auth = app.get(AuthService);
  const audit = app.get(AuditService);
  const db = database.db;
  const created: string[] = [];
  const skipped: string[] = [];
  const hash = opts.passwordHash ?? (password ? await auth.hashPassword(password) : null);
  if (!hash) throw new Error('Butuh SEED_PASSWORD atau passwordHash.');

  const exists = async (phone: string) =>
    !!(await db.selectFrom('accounts').select('id').where('phone_hmac', '=', crypto.hmac(phone)).where('status', '<>', 'DIHAPUS').executeTakeFirst());

  const createUser = async (tx: Parameters<Parameters<DatabaseService['transaction']>[0]>[0], name: string, phone: string, districtId = 'DEV-CIBIRU') => {
    const acc = await tx
      .insertInto('accounts')
      .values({ account_type: 'USER', name, phone_enc: crypto.encrypt(phone), phone_hmac: crypto.hmac(phone), district_id: districtId, password_hash: hash, status: 'AKTIF', age_declared_at: new Date() })
      .returning('id')
      .executeTakeFirstOrThrow();
    await tx.insertInto('consents').values({ account_id: acc.id, consent_version: consentVersion }).execute();
    await audit.record(tx, { actor: SYSTEM_ACTOR, action: 'DEV_SEED_ACCOUNT', objectType: 'ACCOUNT', personAccountId: acc.id, reasonCode: 'DEV_SEED' });
    return acc.id;
  };

  // ---- Donatur terverifikasi (anonim) + Donatur menunggu verifikasi
  if (await exists(SEED_PHONES.donor)) skipped.push('Donatur (sudah ada)');
  else {
    await database.transaction(async (tx) => {
      const id = await createUser(tx, 'Siti Rahmawati', SEED_PHONES.donor);
      await tx.insertInto('donor_profiles').values({ account_id: id, verification_status: 'TERVERIFIKASI', is_anonymous: true, display_name: null, verified_at: new Date() }).execute();
    });
    created.push(`Donatur TERVERIFIKASI ${SEED_PHONES.donor}`);
  }
  if (await exists(SEED_PHONES.donorPending)) skipped.push('Donatur menunggu (sudah ada)');
  else {
    await database.transaction(async (tx) => {
      const id = await createUser(tx, 'Budi Santoso', SEED_PHONES.donorPending);
      await tx.insertInto('donor_profiles').values({ account_id: id, verification_status: 'MENUNGGU_VERIFIKASI', is_anonymous: false, display_name: 'Budi S.' }).execute();
    });
    created.push(`Donatur MENUNGGU_VERIFIKASI ${SEED_PHONES.donorPending}`);
  }

  // ---- Organisasi TERVERIFIKASI dengan CP Utama + CP Operasional
  if (await exists(SEED_PHONES.cpPrimary)) skipped.push('Organisasi & CP (sudah ada)');
  else {
    await database.transaction(async (tx) => {
      const primaryId = await createUser(tx, 'Rina Marlina', SEED_PHONES.cpPrimary);
      const opId = await createUser(tx, 'Dedi Kurniawan', SEED_PHONES.cpOperational);
      const org = await tx
        .insertInto('organizations')
        .values({
          name: 'Posko Peduli RW 05 Cibiru',
          name_normalized: 'peduli rw 05 cibiru',
          category_code: 'DAPUR_UMUM_POSKO',
          address_line: 'Jl. Cibiru Indah No. 5, RT 02/RW 05, Cipadung Wetan, Cibiru',
          address_normalized: 'cibiru indah 5 rt 02 rw 05 cipadung wetan cibiru',
          district_id: 'DEV-CIBIRU',
          lat: '-6.937120',
          lng: '107.718060',
          description: 'Dapur umum warga RW 05 yang menyiapkan makan siang untuk 35 lansia dan keluarga prasejahtera setiap hari.',
          status: 'TERVERIFIKASI',
          verified_at: new Date(),
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      const primary = await tx.insertInto('cp_memberships').values({ organization_id: org.id, account_id: primaryId, role: 'PRIMARY', status: 'TERVERIFIKASI', position_title: 'Ketua Posko', verified_at: new Date() }).returning('id').executeTakeFirstOrThrow();
      const op = await tx.insertInto('cp_memberships').values({ organization_id: org.id, account_id: opId, role: 'OPERATIONAL', status: 'TERVERIFIKASI', position_title: 'Bendahara', invited_by: primary.id, verified_at: new Date() }).returning('id').executeTakeFirstOrThrow();
      await tx.insertInto('cp_permissions').values([
        { membership_id: op.id, permission: 'KELOLA_PENERIMAAN', granted_by: primary.id },
        { membership_id: op.id, permission: 'SETUJUI_ONGKIR', granted_by: primary.id },
      ]).execute();
      await audit.record(tx, { actor: SYSTEM_ACTOR, action: 'DEV_SEED_ORGANIZATION', objectType: 'ORGANIZATION', objectId: org.id, reasonCode: 'DEV_SEED' });
    });
    created.push(`CP Utama ${SEED_PHONES.cpPrimary}`, `CP Operasional ${SEED_PHONES.cpOperational} (izin KELOLA_PENERIMAAN, SETUJUI_ONGKIR)`);
  }

  // ---- Donatur & organisasi tambahan
  for (const d of EXTRA_DONORS) {
    if (await exists(d.phone)) { skipped.push(`Donatur ${d.name} (sudah ada)`); continue; }
    await database.transaction(async (tx) => {
      const id = await createUser(tx, d.name, d.phone, d.district);
      await tx.insertInto('donor_profiles').values({ account_id: id, verification_status: d.status, is_anonymous: d.anonymous, display_name: d.display, verified_at: d.status === 'TERVERIFIKASI' ? new Date() : null }).execute();
    });
    created.push(`Donatur ${d.status} ${d.name}`);
  }
  for (const o of EXTRA_ORGS) {
    if (await exists(o.phone)) { skipped.push(`${o.name} (sudah ada)`); continue; }
    await database.transaction(async (tx) => {
      const cpId = await createUser(tx, o.cpName, o.phone, o.district);
      const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\b(jl|no|panti|asuhan|rumah)\b/g, ' ').replace(/\s+/g, ' ').trim();
      const org = await tx
        .insertInto('organizations')
        .values({ name: o.name, name_normalized: norm(o.name), category_code: o.category, address_line: o.address, address_normalized: norm(o.address), district_id: o.district, lat: o.lat, lng: o.lng, description: o.description, status: 'TERVERIFIKASI', verified_at: new Date() })
        .returning('id')
        .executeTakeFirstOrThrow();
      await tx.insertInto('cp_memberships').values({ organization_id: org.id, account_id: cpId, role: 'PRIMARY', status: 'TERVERIFIKASI', position_title: o.position, verified_at: new Date() }).execute();
      await audit.record(tx, { actor: SYSTEM_ACTOR, action: 'DEV_SEED_ORGANIZATION', objectType: 'ORGANIZATION', objectId: org.id, reasonCode: 'DEV_SEED' });
    });
    created.push(`Organisasi ${o.name} (CP Utama ${o.cpName})`);
  }

  // ---- 2 Admin lewat jalur bootstrap resmi
  const sb = await db.selectFrom('system_bootstrap').select('bootstrap_locked').where('id', '=', 1).executeTakeFirstOrThrow();
  if (sb.bootstrap_locked || opts.skipAdmins || !password) {
    skipped.push('Admin (bootstrap sudah terkunci; gunakan Admin yang ada)');
  } else {
    await bootstrapDevAdmins(app, password as string, { admin1: SEED_PHONES.admin1, admin2: SEED_PHONES.admin2 });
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
  names: [string, string] = ['Fajar Ramadhan', 'Laila Hasanah'],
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
