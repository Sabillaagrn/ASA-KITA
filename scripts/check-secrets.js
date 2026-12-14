#!/usr/bin/env node
/**
 * Pemeriksa rahasia sederhana (npm run secrets:check) untuk CI dan sebelum commit.
 * Memindai berkas yang DILACAK git (+ yang di-stage) untuk pola kunci/kredensial dan berkas terlarang (.env, *.pem).
 * Bukan pengganti pemindai khusus (gitleaks dsb.); keluar kode 1 bila ada temuan.
 * Pengecualian baris: tambahkan komentar `secrets-check: allow` pada baris yang memang contoh/dummy.
 */
'use strict';
const { execFileSync } = require('node:child_process');
const { readFileSync, statSync } = require('node:fs');

const FORBIDDEN_FILES = [/(^|\/)\.env(\.(?!example$)[^/]+)?$/, /\.(pem|key|p12|pfx)$/i, /(^|\/)credentials[^/]*\.json$/i, /(^|\/)secrets\//, /\.(dump|backup)$/i, /(^|\/)backups\//];
const PATTERNS = [
  { name: 'AWS access key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'Private key', re: /-----BEGIN (RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/ },
  { name: 'GitHub token', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { name: 'Slack token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: 'Google API key', re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: 'Anthropic/OpenAI key', re: /\bsk-(ant-)?[A-Za-z0-9_-]{32,}\b/ },
  { name: 'URL dengan sandi', re: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:[^\s@/]{6,}@[^\s/]+/i },
  { name: 'Hex 64 sebagai nilai kunci', re: /\b(SESSION_SECRET|ENCRYPTION_KEY|HMAC_KEY|SEED_PASSWORD|DATABASE_PASSWORD)\s*[=:]\s*['"]?[A-Za-z0-9+/_-]{16,}/ },
];
const SKIP = [/^package-lock\.json$/, /^docs\/source\//, /\.(png|jpe?g|gif|pdf|ico|woff2?)$/i];

const files = new Set(
  execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' })
    .split('\0')
    .filter(Boolean),
);
const findings = [];
for (const f of files) {
  if (FORBIDDEN_FILES.some((re) => re.test(f))) {
    findings.push(`${f}: berkas terlarang (harus di-.gitignore)`);
    continue;
  }
  if (SKIP.some((re) => re.test(f))) continue;
  let text;
  try {
    if (statSync(f).size > 2_000_000) continue;
    text = readFileSync(f, 'utf8');
  } catch {
    continue; // berkas dihapus di working tree
  }
  text.split(/\r?\n/).forEach((line, i) => {
    if (line.includes('secrets-check: allow')) return;
    for (const p of PATTERNS) if (p.re.test(line)) findings.push(`${f}:${i + 1}: ${p.name}`);
  });
}
if (findings.length) {
  console.error(`✖ ${findings.length} temuan rahasia potensial:\n  ${findings.join('\n  ')}`);
  process.exit(1);
}
console.log(`✔ secrets:check — ${files.size} berkas dipindai, tidak ada temuan.`);
