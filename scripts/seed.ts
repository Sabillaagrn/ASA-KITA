/**
 * Seed DEVELOPMENT (data contoh bernama natural). Menolak berjalan bila NODE_ENV=production.
 *
 *   SEED_PASSWORD=<sandi-dev> npm run seed
 *
 * - Kecamatan DEV-*, katalog barang & makanan, layanan kurir (KURIR_LOKAL COD / non-COD, RELAWAN), kata terlarang contoh.
 * - Akun dummy: Donatur (terverifikasi & menunggu), CP Utama + CP Operasional (organisasi terverifikasi),
 *   organisasi & donatur tambahan, 2 Admin lewat jalur bootstrap resmi. Penanda dev: ID `DEV-*` & nomor +62811000xxxx.
 * - Idempoten: data referensi di-upsert; akun yang sudah ada dilewati; bootstrap dilewati bila sudah terkunci.
 * - Sandi semua akun dummy = SEED_PASSWORD (wajib, tanpa default). Jangan pakai sandi ini di lingkungan lain.
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { loadEnv } from '../src/config/env';
import { loadDotEnv } from '../src/config/load-dotenv';
import { DatabaseService } from '../src/database/database.service';
import { assertSeedPassword, seedDummyAccounts } from './seed/accounts';
import { seedReferenceData } from './seed/reference';

async function main(): Promise<void> {
  loadDotEnv();
  if ((process.env.NODE_ENV ?? 'development') === 'production') {
    throw new Error('Seed development ditolak: NODE_ENV=production.');
  }
  const password = assertSeedPassword(process.env.SEED_PASSWORD);
  const env = loadEnv();
  const app = await NestFactory.createApplicationContext(AppModule.forRoot(env), { logger: ['error', 'warn'] });
  try {
    const ref = await seedReferenceData(app.get(DatabaseService).db);
    console.log(`Data referensi: ${ref.districts} kecamatan, ${ref.catalog} item katalog, ${ref.couriers} layanan kurir, ${ref.blockedWords} kata terlarang.`);
    const acc = await seedDummyAccounts(app, password, env.CONSENT_VERSION);
    for (const c of acc.created) console.log(`  + ${c}`);
    for (const s of acc.skipped) console.log(`  = dilewati: ${s}`);
    console.log('Seed selesai. Sandi akun = SEED_PASSWORD.');
  } finally {
    await app.close();
  }
}

main().catch((e) => {
  console.error(`Seed gagal: ${(e as Error).message}`);
  process.exit(1);
});
