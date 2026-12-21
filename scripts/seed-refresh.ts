/**
 * Segarkan DB development yang sudah ter-seed: buang penanda "(DUMMY)"/"[DUMMY]" lama dan tambah data contoh.
 *
 *   npm run seed:refresh
 *
 * - Data referensi di-upsert (nama natural, kecamatan/katalog/kurir tambahan).
 * - Akun & organisasi seed lama di-rename berdasarkan nomor seed (+62811000xxxx). Sandi TIDAK diubah.
 * - Teks bebas lama (deskripsi hibah/pengajuan) dibersihkan dari penanda.
 * - Akun tambahan memakai hash sandi akun Donatur seed yang sudah ada (sandi sama dengan SEED_PASSWORD Anda).
 * - Audit log tidak disentuh (append-only).
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { sql } from 'kysely';
import { AppModule } from '../src/app.module';
import { loadEnv } from '../src/config/env';
import { loadDotEnv } from '../src/config/load-dotenv';
import { DatabaseService } from '../src/database/database.service';
import { CryptoService } from '../src/infrastructure/crypto/crypto.service';
import { SEED_PHONES, seedDummyAccounts } from './seed/accounts';
import { seedReferenceData } from './seed/reference';

const RENAME: Record<string, string> = {
  [SEED_PHONES.donor]: 'Siti Rahmawati',
  [SEED_PHONES.donorPending]: 'Budi Santoso',
  [SEED_PHONES.cpPrimary]: 'Rina Marlina',
  [SEED_PHONES.cpOperational]: 'Dedi Kurniawan',
  [SEED_PHONES.admin1]: 'Fajar Ramadhan',
  [SEED_PHONES.admin2]: 'Laila Hasanah',
};

async function main(): Promise<void> {
  loadDotEnv();
  if ((process.env.NODE_ENV ?? 'development') === 'production') throw new Error('Ditolak: NODE_ENV=production.');
  const env = loadEnv();
  const app = await NestFactory.createApplicationContext(AppModule.forRoot(env), { logger: ['error', 'warn'] });
  try {
    const db = app.get(DatabaseService).db;
    const crypto = app.get(CryptoService);
    const ref = await seedReferenceData(db);
    console.log(`Referensi: ${ref.districts} kecamatan, ${ref.catalog} katalog, ${ref.couriers} kurir.`);

    for (const [phone, name] of Object.entries(RENAME)) {
      const r = await db.updateTable('accounts').set({ name }).where('phone_hmac', '=', crypto.hmac(phone)).executeTakeFirst();
      if (Number(r.numUpdatedRows)) console.log(`  ~ akun → ${name}`);
    }
    await db.updateTable('donor_profiles').set({ display_name: sql`regexp_replace(display_name, '\\s*\\(DUMMY\\)', '')` }).where('display_name', 'like', '%(DUMMY)%').execute();
    await db.updateTable('donor_profiles').set({ display_name: 'Budi S.' }).where('display_name', '=', 'Budi').execute();
    await db
      .updateTable('organizations')
      .set({
        name: 'Posko Peduli RW 05 Cibiru',
        name_normalized: 'peduli rw 05 cibiru',
        address_line: 'Jl. Cibiru Indah No. 5, RT 02/RW 05, Cipadung Wetan, Cibiru',
        address_normalized: 'cibiru indah 5 rt 02 rw 05 cipadung wetan cibiru',
        description: 'Dapur umum warga RW 05 yang menyiapkan makan siang untuk 35 lansia dan keluarga prasejahtera setiap hari.',
      })
      .where('name', '=', '[DUMMY] Posko Peduli RW 05')
      .execute();
    await db.updateTable('cp_memberships').set({ position_title: sql`regexp_replace(position_title, '\\s*\\(DUMMY\\)', '')` }).where('position_title', 'like', '%(DUMMY)%').execute();

    // Teks bebas lama yang masih memuat penanda.
    await db.updateTable('donations').set({ description: sql`regexp_replace(description, '\\s*\\(DUMMY\\)', '', 'g')` }).where('description', 'like', '%(DUMMY)%').execute();

    // Akun uji integrasi FE (dibuat saat pengujian) → nama natural.
    await db.updateTable('accounts').set({ name: 'Ahmad Fauzi' }).where('phone_hmac', '=', crypto.hmac('+6281299990011')).execute();
    await db
      .updateTable('organizations')
      .set({
        name: 'Dapur Umum Al-Ikhlas Antapani',
        name_normalized: 'dapur umum al ikhlas antapani',
        address_line: 'Jl. Terusan Jakarta No. 12, RT 01/RW 02, Antapani Tengah',
        address_normalized: 'terusan jakarta 12 rt 01 rw 02 antapani tengah',
        description: 'Dapur umum masjid yang membagikan makanan untuk warga terdampak banjir dan pekerja harian di Antapani.',
      })
      .where('name', '=', 'Posko Uji Integrasi')
      .execute();

    const donor = await db.selectFrom('accounts').select('password_hash').where('phone_hmac', '=', crypto.hmac(SEED_PHONES.donor)).executeTakeFirst();
    if (!donor?.password_hash) throw new Error('Akun Donatur seed tidak ditemukan; jalankan `npm run seed` dulu.');
    const acc = await seedDummyAccounts(app, null, env.CONSENT_VERSION, { passwordHash: donor.password_hash, skipAdmins: true });
    for (const c of acc.created) console.log(`  + ${c}`);
    console.log('Selesai.');
  } finally {
    await app.close();
  }
}

main().catch((e) => {
  console.error(`seed:refresh gagal: ${(e as Error).message}`);
  process.exit(1);
});
