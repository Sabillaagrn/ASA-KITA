#!/usr/bin/env node
/**
 * Mock server untuk tim Frontend: menjawab setiap operasi di docs/api/openapi.json dengan CONTOH dari spesifikasi
 * (envelope { success, data, meta }). Tanpa DB, tanpa logika bisnis, tanpa autentikasi nyata.
 *
 *   npm run mock:api                    # port 4010
 *   MOCK_PORT=5000 npm run mock:api
 *
 * Pilih respons lain dengan header `Prefer: code=404` (bila spesifikasi memuat contoh untuk status itu).
 * Setiap respons diberi header `X-Mock: true` dan `X-Implementation-Status` dari spesifikasi.
 */
'use strict';
const http = require('node:http');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { randomUUID } = require('node:crypto');

const specPath = process.env.MOCK_SPEC ?? join(__dirname, '..', 'docs', 'api', 'openapi.json');
const spec = JSON.parse(readFileSync(specPath, 'utf8'));
const port = Number(process.env.MOCK_PORT ?? 4010);

/** Ubah path OpenAPI (/api/v1/x/{id}) menjadi regex. */
const routes = [];
for (const [path, ops] of Object.entries(spec.paths)) {
  const keys = [];
  const re = new RegExp(`^${path.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{([^}]+)\}/g, (_m, k) => (keys.push(k), '([^/]+)'))}/?$`);
  const literalSegments = path.split('/').filter((s) => s && !s.startsWith('{')).length;
  for (const [method, op] of Object.entries(ops)) {
    if (!['get', 'post', 'put', 'patch', 'delete'].includes(method)) continue;
    routes.push({ method: method.toUpperCase(), path, re, keys, op, literalSegments });
  }
}
// Path literal lebih spesifik didahulukan (mis. /files/blob/{token} sebelum /files/{id}/content).
routes.sort((a, b) => b.literalSegments - a.literalSegments);

function pickResponse(op, prefer) {
  const statuses = Object.keys(op.responses ?? {});
  const wanted = prefer && statuses.includes(prefer) ? prefer : statuses.find((s) => /^2/.test(s)) ?? statuses[0];
  const content = op.responses?.[wanted]?.content?.['application/json'];
  return { status: Number(wanted) || 200, body: content?.example ?? null };
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${port}`);
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin ?? '*');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Idempotency-Key, X-CSRF-Token, Prefer');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') return res.writeHead(204).end();
  const route = routes.find((r) => r.method === req.method && r.re.test(url.pathname));
  const requestId = randomUUID();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Mock', 'true');
  if (!route) {
    res.writeHead(404);
    return res.end(JSON.stringify({ success: false, error: { code: 'NOT_FOUND', message: 'Operasi tidak ada di spesifikasi OpenAPI.', details: { method: req.method, path: url.pathname } }, meta: { requestId } }));
  }
  const prefer = /code=(\d{3})/.exec(String(req.headers.prefer ?? ''))?.[1];
  const { status, body } = pickResponse(route.op, prefer);
  res.setHeader('X-Implementation-Status', route.op['x-implementation-status'] ?? 'unknown');
  if (status === 204) return res.writeHead(204).end();
  const payload = body && typeof body === 'object' && 'meta' in body ? { ...body, meta: { ...body.meta, requestId } } : body;
  res.writeHead(status);
  res.end(JSON.stringify(payload));
});

server.listen(port, () => {
  console.log(`Mock ASA KITA API (${routes.length} operasi dari ${specPath}) di http://localhost:${port}/api/v1`);
});
