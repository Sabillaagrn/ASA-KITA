/**
 * Hasilkan docs/api/openapi.json dari controller + dekorator @ApiDoc (sumber kebenaran: kode).
 * `npm run openapi:generate` lalu mengonversinya ke docs/api/openapi.yaml dengan `redocly bundle`.
 * Tidak membuka koneksi DB maupun port; env diisi nilai DUMMY bila tidak ada (hanya untuk membangun modul).
 */
import 'reflect-metadata';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { buildOpenApi, createApp } from '../src/bootstrap';
import { loadEnv } from '../src/config/env';
import { loadDotEnv } from '../src/config/load-dotenv';
import { ERROR_CATALOG } from '../src/common/errors/error-catalog';

async function main(): Promise<void> {
  loadDotEnv();
  const defaults: Record<string, string> = {
    NODE_ENV: 'development',
    DATABASE_NAME: 'openapi_dummy',
    DATABASE_USER: 'openapi_dummy',
    DATABASE_PASSWORD: 'openapi_dummy_tidak_dipakai', // secrets-check: allow (dummy, tidak pernah dipakai koneksi)
    SESSION_SECRET: randomBytes(32).toString('hex'),
    ENCRYPTION_KEY: randomBytes(32).toString('hex'),
    HMAC_KEY: randomBytes(32).toString('hex'),
    WHATSAPP_PROVIDER: 'mock',
    STORAGE_DRIVER: 'local',
    WORKER_ENABLED_IN_API: 'false',
  };
  for (const [k, v] of Object.entries(defaults)) process.env[k] ??= v;
  const env = loadEnv();
  const app = await createApp(env, { logger: false });
  const doc = buildOpenApi(app);
  const ops = Object.values(doc.paths).flatMap((p) => Object.values(p as Record<string, { 'x-implementation-status'?: string }>));
  const byStatus = ops.reduce<Record<string, number>>((acc, o) => ((acc[o['x-implementation-status'] ?? 'unknown'] = (acc[o['x-implementation-status'] ?? 'unknown'] ?? 0) + 1), acc), {});
  const out = join(__dirname, '..', 'docs', 'api');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'openapi.json'), `${JSON.stringify(doc, null, 2)}\n`);
  writeFileSync(join(out, 'api-error-catalog.md'), errorCatalogMd());
  await app.close();
  console.log(`OpenAPI: ${Object.keys(doc.paths).length} path, ${ops.length} operasi, status ${JSON.stringify(byStatus)} → docs/api/openapi.json`);
}

/** docs/api/api-error-catalog.md dari src/common/errors/error-catalog.ts (sumber kebenaran). */
function errorCatalogMd(): string {
  const src = readFileSync(join(__dirname, '..', 'src', 'common', 'errors', 'error-catalog.ts'), 'utf8');
  const rows = Object.entries(ERROR_CATALOG)
    .sort(([a, x], [b, y]) => x.status - y.status || a.localeCompare(b))
    .map(([code, e]) => {
      const added = new RegExp(`\\b${code}:.*// \\*`).test(src) ? 'tambahan implementasi' : 'Task 04 §1.1';
      return `| ${e.status} | \`${code}\` | ${e.message} | ${added} |`;
    });
  return [
    '# Katalog Error API ASA KITA',
    '',
    '> **Dihasilkan otomatis** dari \`src/common/errors/error-catalog.ts\` oleh \`npm run openapi:generate\`. Jangan diedit manual.',
    '',
    'Format semua error:',
    '',
    '\`\`\`json',
    '{ "success": false, "error": { "code": "VERSION_CONFLICT", "message": "…", "details": { "currentVersion": 3 } }, "meta": { "requestId": "…" } }',
    '\`\`\`',
    '',
    '- \`code\` stabil (bahasa Inggris) — FE bercabang berdasarkan \`code\`, bukan \`message\`.',
    '- \`message\` bahasa Indonesia santun; boleh ditampilkan langsung, tetapi dapat diganti teks FE.',
    '- \`details\`: \`VALIDATION_ERROR\` → array \`{ field, message }\`; konflik status → \`{ currentStatus, transition }\`; lainnya objek atau null.',
    '- 404 juga dipakai untuk objek yang **tidak boleh diketahui keberadaannya** oleh pemanggil (anti-enumerasi).',
    '- 429 menyertakan header \`Retry-After\`.',
    '',
    `Total ${rows.length} kode.`,
    '',
    '| HTTP | Kode | Pesan bawaan | Asal |',
    '|---|---|---|---|',
    ...rows,
    '',
  ].join('\n');
}

main().catch((e) => {
  console.error(e instanceof Error ? e.stack : e);
  process.exit(1);
});
