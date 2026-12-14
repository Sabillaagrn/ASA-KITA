import type { NestExpressApplication } from '@nestjs/platform-express';
import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { bootstrapDevAdmins } from '../../scripts/seed/accounts';
import { createApp } from '../../src/bootstrap';
import { loadEnv } from '../../src/config/env';
import { DatabaseService, Db } from '../../src/database/database.service';
import { Clock } from '../../src/infrastructure/clock/clock';
import { MESSAGE_SENDER, MockMessageSender } from '../../src/infrastructure/whatsapp/message-sender';
import { resetTestDatabase } from './db';

export const PREFIX = '/api/v1';
/** Sandi test dibangkitkan acak per proses (tidak ada sandi tertanam). Memenuhi kebijakan: huruf + angka. */
export const TEST_PASSWORD = `Tst${randomBytes(8).toString('hex')}9`;

/** PNG 1×1 valid tanpa metadata; PDF minimal. */
export const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
export const PDF_MIN = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', 'latin1');

let phoneSeq = 0;
/** Nomor WA unik per test (format Indonesia valid, prefiks dummy 0811-99). */
export function uniquePhone(): string {
  phoneSeq++;
  return `+62811990${String(process.pid % 1000).padStart(3, '0')}${String(phoneSeq).padStart(3, '0')}`;
}

export interface TestApp {
  app: NestExpressApplication;
  server: any;
  db: Db;
  sender: MockMessageSender;
  clock: Clock;
  close(): Promise<void>;
}

export async function createTestApp(): Promise<TestApp> {
  await resetTestDatabase();
  const env = loadEnv();
  const app = await createApp(env, { logger: false });
  await app.init();
  return {
    app,
    server: app.getHttpServer(),
    db: app.get(DatabaseService).db,
    sender: app.get<MockMessageSender>(MESSAGE_SENDER),
    clock: app.get(Clock),
    close: async () => {
      app.get(Clock).setFixed(null);
      await app.close();
    },
  };
}

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

/** Pembantu HTTP: Bearer token + Idempotency-Key otomatis untuk POST. */
export class Api {
  constructor(private readonly t: TestApp) {}

  call(method: Method, url: string, token?: string | null, body?: unknown, opts: { idem?: string | false; headers?: Record<string, string> } = {}) {
    let r = request(this.t.server)[method](`${PREFIX}${url}`);
    if (token) r = r.set('Authorization', `Bearer ${token}`);
    if (method === 'post' && opts.idem !== false) r = r.set('Idempotency-Key', opts.idem ?? randomUUID());
    for (const [k, v] of Object.entries(opts.headers ?? {})) r = r.set(k, v);
    return body === undefined ? r : r.send(body as object);
  }
  get(url: string, token?: string | null) {
    return this.call('get', url, token);
  }
  post(url: string, token: string | null, body?: unknown, opts?: { idem?: string | false }) {
    return this.call('post', url, token, body ?? {}, opts);
  }
  put(url: string, token: string | null, body?: unknown) {
    return this.call('put', url, token, body ?? {});
  }

  otp(phone: string, templatePrefix: string): string {
    const m = this.t.sender.lastTo(phone, templatePrefix);
    if (!m) throw new Error(`OTP ${templatePrefix} untuk ${phone} tidak ditemukan di MockMessageSender`);
    return m.params.code;
  }

  /** Registrasi + OTP → token sesi akun baru. */
  async register(name: string, phone = uniquePhone(), districtId = 'DEV-CIBIRU'): Promise<{ token: string; accountId: string; phone: string }> {
    const reg = await this.post('/auth/register', null, { name, phone, districtId, password: TEST_PASSWORD, ageConfirmed: true, consentVersion: process.env.CONSENT_VERSION ?? '2026-12-v1' });
    if (reg.status !== 202) throw new Error(`register ${reg.status} ${JSON.stringify(reg.body)}`);
    const ver = await this.post('/auth/otp/verify', null, { otpChallengeId: reg.body.data.otpChallengeId, code: this.otp(phone, 'OTP_REGISTRASI') });
    if (ver.status !== 200) throw new Error(`otp/verify ${ver.status} ${JSON.stringify(ver.body)}`);
    const me = await this.get('/me', ver.body.data.token);
    return { token: ver.body.data.token, accountId: me.body.data.id, phone };
  }

  /** Login Admin + step-up OTP → token yang sudah dirotasi. */
  async adminLogin(phone: string): Promise<string> {
    const login = await this.post('/auth/login', null, { phone, password: TEST_PASSWORD });
    if (login.status !== 200) throw new Error(`login ${login.status} ${JSON.stringify(login.body)}`);
    const up = await this.post('/auth/step-up', login.body.data.token, { otpChallengeId: login.body.data.stepUpChallengeId, code: this.otp(phone, 'OTP_STEP_UP_ADMIN') }, { idem: false });
    if (up.status !== 200) throw new Error(`step-up ${up.status} ${JSON.stringify(up.body)}`);
    return up.body.data.token;
  }

  /** Unggah berkas 2 langkah: intent (POST) lalu isi biner (PUT). */
  async upload(token: string, kind: string, subjectType: string, subjectId: string, content: Buffer = PNG_1PX, contentType = 'image/png'): Promise<string> {
    const intent = await this.post('/files/upload-intents', token, { kind, subjectType, subjectId, contentType, sizeBytes: content.length });
    if (intent.status !== 201) throw new Error(`upload-intent ${kind} ${intent.status} ${JSON.stringify(intent.body)}`);
    const put = await request(this.t.server).put(`${PREFIX}/files/${intent.body.data.fileId}/content`).set('Authorization', `Bearer ${token}`).set('Content-Type', contentType).send(content);
    if (put.status !== 200) throw new Error(`upload-content ${kind} ${put.status} ${JSON.stringify(put.body)}`);
    return intent.body.data.fileId;
  }
}

export interface Admins {
  admin1: { id: string; phone: string; token: string };
  admin2: { id: string; phone: string; token: string };
}

/** 2 Admin lewat jalur bootstrap (sama dengan seed) lalu login + step-up. */
export async function setupAdmins(t: TestApp, api: Api): Promise<Admins> {
  const p1 = uniquePhone();
  const p2 = uniquePhone();
  const ids = await bootstrapDevAdmins(t.app, TEST_PASSWORD, { admin1: p1, admin2: p2 }, ['[TEST] Admin Satu', '[TEST] Admin Dua']);
  return {
    admin1: { id: ids.admin1Id, phone: p1, token: await api.adminLogin(p1) },
    admin2: { id: ids.admin2Id, phone: p2, token: await api.adminLogin(p2) },
  };
}

/** Checklist semua butir LOLOS untuk satu subjek verifikasi. */
export function passAll(codes: string[]) {
  return { items: codes.map((itemCode) => ({ itemCode, result: 'LOLOS' })) };
}
