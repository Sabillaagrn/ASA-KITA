/**
 * Bootstrap 2 Admin pertama (TD-21, PD-03). TIDAK ada endpoint HTTP untuk ini.
 *
 *   npm run admin:bootstrap -- --admin1 "Nama Satu" "+6281...." --admin2 "Nama Dua" "+6281...."
 *
 * - Membuat tepat dua akun Admin dengan izin KELOLA_ADMIN, lalu mengunci bootstrap.
 * - Sandi tidak pernah ditetapkan operator: setiap Admin menerima OTP aktivasi di WhatsApp-nya,
 *   lalu memanggil POST /api/v1/auth/admin-activation. (Mode mock: OTP tercetak di log, khusus development.)
 * - Production: jalankan oleh operator infrastruktur dengan peran DB terpisah (prosedur PD-03).
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { loadEnv } from '../src/config/env';
import { loadDotEnv } from '../src/config/load-dotenv';
import { AdminGovernanceService } from '../src/modules/admin/admin-governance.service';

function arg(name: string): [string, string] {
  const i = process.argv.indexOf(name);
  if (i < 0 || !process.argv[i + 1] || !process.argv[i + 2]) throw new Error(`Argumen ${name} "Nama" "+62…" wajib`);
  return [process.argv[i + 1], process.argv[i + 2]];
}

async function main(): Promise<void> {
  loadDotEnv();
  const env = loadEnv();
  const [n1, p1] = arg('--admin1');
  const [n2, p2] = arg('--admin2');
  const app = await NestFactory.createApplicationContext(AppModule.forRoot(env), { logger: ['error', 'warn', 'log'] });
  try {
    const res = await app.get(AdminGovernanceService).bootstrap([{ name: n1, phone: p1 }, { name: n2, phone: p2 }]);
    console.log('Bootstrap selesai dan TERKUNCI. Admin dibuat:');
    for (const r of res) console.log(`  - ${r.maskedPhone}  akun=${r.accountId}  otpChallengeId=${r.activationChallengeId}`);
    console.log('Setiap Admin mengaktifkan akun via POST /api/v1/auth/admin-activation dalam 5 menit (TO-10).');
  } finally {
    await app.close();
  }
}

main().catch((e) => {
  console.error(`Bootstrap gagal: ${e.message}`);
  process.exit(1);
});
