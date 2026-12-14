#!/usr/bin/env node
/**
 * Hasilkan docs/api/api-endpoint-matrix.md dari docs/api/openapi.json (dijalankan oleh `npm run openapi:generate`).
 * Sumber kebenaran tetap kode (@ApiDoc); berkas ini jangan diedit manual.
 */
'use strict';
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..');
const spec = JSON.parse(readFileSync(join(root, 'docs', 'api', 'openapi.json'), 'utf8'));
const rows = [];
for (const [path, ops] of Object.entries(spec.paths)) {
  for (const [method, op] of Object.entries(ops)) {
    if (!['get', 'post', 'put', 'patch', 'delete'].includes(method)) continue;
    const req = /\*\*Kebutuhan:\*\* ([^\n]+)/.exec(op.description ?? '')?.[1] ?? '';
    const ok = Object.keys(op.responses ?? {}).find((s) => /^2/.test(s)) ?? '';
    const errors = Object.values(op.responses ?? {})
      .map((r) => /Kode error: (.+)/.exec(r.description ?? '')?.[1])
      .filter(Boolean)
      .join(', ')
      .split(', ')
      .filter((c) => c && c !== 'UNAUTHENTICATED' && c !== 'VALIDATION_ERROR');
    rows.push({
      tag: (op.tags ?? ['-'])[0],
      method: method.toUpperCase(),
      path: path.replace(/^\/api\/v1/, ''),
      summary: (op.summary ?? '').replace(/\|/g, '\\|'),
      access: String(op['x-access'] ?? '').replace(/\|/g, '\\|'),
      status: op['x-implementation-status'] ?? '?',
      ok,
      idem: /Idempotency-Key/.test(op.description ?? '') ? 'ya' : '',
      req: req.replace(/\|/g, '\\|'),
      errors: [...new Set(errors)].join(', '),
    });
  }
}
rows.sort((a, b) => a.tag.localeCompare(b.tag) || a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
const count = rows.reduce((acc, r) => ((acc[r.status] = (acc[r.status] ?? 0) + 1), acc), {});
const out = [
  '# Matriks Endpoint API ASA KITA',
  '',
  '> **Dihasilkan otomatis** dari `docs/api/openapi.json` oleh `scripts/generate-endpoint-matrix.js` (`npm run openapi:generate`). Jangan diedit manual.',
  '> Prefix semua path: `/api/v1`. Status implementasi berasal dari `x-implementation-status` pada kode (`@ApiDoc`).',
  '',
  `Total **${rows.length} operasi** — ${Object.entries(count).map(([k, v]) => `${k}: ${v}`).join(' · ')}.`,
  '',
  '| Modul | Method | Path | Ringkasan | Akses | Status | Sukses | Idempotency-Key | Kebutuhan | Error khusus |',
  '|---|---|---|---|---|---|---|---|---|---|',
  ...rows.map((r) => `| ${r.tag} | ${r.method} | \`${r.path}\` | ${r.summary} | ${r.access} | ${r.status} | ${r.ok} | ${r.idem} | ${r.req} | ${r.errors} |`),
  '',
];
writeFileSync(join(root, 'docs', 'api', 'api-endpoint-matrix.md'), out.join('\n'));
console.log(`api-endpoint-matrix.md: ${rows.length} operasi ${JSON.stringify(count)}`);
