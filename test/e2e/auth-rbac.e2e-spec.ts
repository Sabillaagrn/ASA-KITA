/**
 * E2E: registrasi + OTP (MockMessageSender), login, RBAC 401/403, step-up Admin, idempotensi.
 * Supertest langsung pada createApp (tanpa port), DB asa_kita_test (reset per suite).
 */
import { randomUUID } from 'node:crypto';
import { Admins, Api, TEST_PASSWORD, TestApp, createTestApp, setupAdmins, uniquePhone } from '../helpers/app';

describe('Auth, RBAC, idempotensi (e2e)', () => {
  let t: TestApp;
  let api: Api;
  let admins: Admins;

  beforeAll(async () => {
    t = await createTestApp();
    api = new Api(t);
    admins = await setupAdmins(t, api);
  });
  afterAll(async () => t?.close());

  describe('registrasi + OTP', () => {
    const phone = uniquePhone();
    let challengeId: string;

    it('POST /auth/register → 202, OTP dikirim via WhatsApp mock (bukan di respons)', async () => {
      const r = await api.post('/auth/register', null, { name: 'Siti Uji', phone, districtId: 'DEV-CIBIRU', password: TEST_PASSWORD, ageConfirmed: true, consentVersion: process.env.CONSENT_VERSION ?? '2026-12-v1' });
      expect(r.status).toBe(202);
      expect(r.body.success).toBe(true);
      expect(r.body.data).toMatchObject({ digits: 4, maskedPhone: expect.stringMatching(/\*\*\*\*/) });
      expect(JSON.stringify(r.body)).not.toContain(api.otp(phone, 'OTP_REGISTRASI'));
      expect(r.body.meta.requestId).toEqual(expect.any(String));
      challengeId = r.body.data.otpChallengeId;
    });

    it('OTP salah → 422 OTP_INVALID dengan sisa percobaan', async () => {
      const good = api.otp(phone, 'OTP_REGISTRASI');
      const bad = good === '0000' ? '1111' : '0000';
      const r = await api.post('/auth/otp/verify', null, { otpChallengeId: challengeId, code: bad });
      expect(r.status).toBe(422);
      expect(r.body).toMatchObject({ success: false, error: { code: 'OTP_INVALID', details: { attemptsLeft: 4 } } });
    });

    it('login sebelum OTP → 403 (akun MENUNGGU_OTP)', async () => {
      const r = await api.post('/auth/login', null, { phone, password: TEST_PASSWORD });
      expect(r.status).toBe(403);
    });

    it('OTP benar → 200 + token sesi + cookie HttpOnly; akun AKTIF', async () => {
      const r = await api.post('/auth/otp/verify', null, { otpChallengeId: challengeId, code: api.otp(phone, 'OTP_REGISTRASI') });
      expect(r.status).toBe(200);
      expect(r.body.data.token).toMatch(/^sess_/);
      const cookies = ([] as string[]).concat(r.headers['set-cookie'] ?? []);
      expect(cookies.some((c) => c.startsWith('asa_session=') && /HttpOnly/i.test(c))).toBe(true);
      const me = await api.get('/me', r.body.data.token);
      expect(me.status).toBe(200);
      expect(me.body.data).toMatchObject({ status: 'AKTIF', accountType: 'USER', roles: [], phone });
    });

    it('OTP yang sama tidak dapat dipakai ulang', async () => {
      const r = await api.post('/auth/otp/verify', null, { otpChallengeId: challengeId, code: api.otp(phone, 'OTP_REGISTRASI') });
      expect(r.status).toBe(422);
      expect(r.body.error.code).toBe('OTP_INVALID');
    });

    it('nomor sudah terdaftar → 409 DUPLICATE tanpa membocorkan pemilik', async () => {
      const r = await api.post('/auth/register', null, { name: 'Orang Lain', phone, districtId: 'DEV-CIBIRU', password: TEST_PASSWORD, ageConfirmed: true, consentVersion: process.env.CONSENT_VERSION ?? '2026-12-v1' });
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe('DUPLICATE');
      expect(JSON.stringify(r.body)).not.toContain('Siti');
    });

    it('login dengan sandi salah → 401 INVALID_CREDENTIALS; sandi benar → 200', async () => {
      expect((await api.post('/auth/login', null, { phone, password: 'SalahSandi123' })).body.error.code).toBe('INVALID_CREDENTIALS');
      const ok = await api.post('/auth/login', null, { phone, password: TEST_PASSWORD });
      expect(ok.status).toBe(200);
      expect(ok.body.data.stepUpRequired).toBe(false);
    });

    it('validasi DTO → 400 VALIDATION_ERROR dengan detail field', async () => {
      const r = await api.post('/auth/register', null, { name: 'X', phone: '12345', districtId: 'DEV-CIBIRU', password: 'pendek', ageConfirmed: false, consentVersion: 'v' });
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('VALIDATION_ERROR');
      expect(r.body.error.details.map((d: { field: string }) => d.field)).toEqual(expect.arrayContaining(['name', 'phone', 'password', 'ageConfirmed']));
    });
  });

  describe('RBAC', () => {
    let donorToken: string;
    beforeAll(async () => {
      donorToken = (await api.register('Donatur RBAC')).token;
      expect((await api.post('/donor-profile', donorToken, { isAnonymous: false, displayName: 'Donatur RBAC' })).status).toBe(201);
    });

    it('tanpa token → 401 UNAUTHENTICATED (format error baku)', async () => {
      const r = await api.get('/me');
      expect(r.status).toBe(401);
      expect(r.body).toEqual({ success: false, error: { code: 'UNAUTHENTICATED', message: expect.any(String), details: null }, meta: { requestId: expect.any(String) } });
    });
    it('token tidak dikenal → 401', async () => {
      expect((await api.get('/me', 'sess_tidak-ada')).status).toBe(401);
    });
    it('Donatur ke endpoint Admin → 403 FORBIDDEN', async () => {
      const r = await api.get('/admin/match-queue', donorToken);
      expect(r.status).toBe(403);
      expect(r.body.error.code).toBe('FORBIDDEN');
    });
    it('Donatur belum terverifikasi membuat hibah → 403', async () => {
      const r = await api.post('/donations', donorToken, {});
      expect(r.status).toBe(403);
    });
    it('akun tanpa keanggotaan CP ke endpoint CP → 403', async () => {
      expect((await api.get('/organizations/current', donorToken)).status).toBe(403);
    });
    it('Admin sebelum step-up → 403 STEP_UP_REQUIRED; /me tetap boleh', async () => {
      const login = await api.post('/auth/login', null, { phone: admins.admin1.phone, password: TEST_PASSWORD });
      expect(login.status).toBe(200);
      expect(login.body.data).toMatchObject({ stepUpRequired: true, stepUpChallengeId: expect.any(String), activeRole: 'ADMIN' });
      const r = await api.get('/admin/match-queue', login.body.data.token);
      expect(r.status).toBe(403);
      expect(r.body.error.code).toBe('STEP_UP_REQUIRED');
      expect((await api.get('/me', login.body.data.token)).status).toBe(200);
    });
    it('Admin setelah step-up → 200; token lama dicabut (rotasi)', async () => {
      const login = await api.post('/auth/login', null, { phone: admins.admin2.phone, password: TEST_PASSWORD });
      const up = await api.post('/auth/step-up', login.body.data.token, { otpChallengeId: login.body.data.stepUpChallengeId, code: api.otp(admins.admin2.phone, 'OTP_STEP_UP_ADMIN') }, { idem: false });
      expect(up.status).toBe(200);
      expect((await api.get('/admin/match-queue', up.body.data.token)).status).toBe(200);
      expect((await api.get('/me', login.body.data.token)).status).toBe(401);
    });
    it('Admin tidak dapat membuat profil Donatur (BR-29)', async () => {
      const r = await api.post('/donor-profile', admins.admin1.token, { isAnonymous: true });
      expect(r.status).toBe(403);
    });
    it('cookie tanpa X-CSRF-Token untuk POST → 403 CSRF_TOKEN_INVALID', async () => {
      const phone = uniquePhone();
      const u = await api.register('Cookie User', phone);
      const r = await api.call('post', '/donor-profile', null, { isAnonymous: true }, { headers: { Cookie: `asa_session=${u.token}` } });
      expect(r.status).toBe(403);
      expect(r.body.error.code).toBe('CSRF_TOKEN_INVALID');
    });
  });

  describe('Idempotency-Key', () => {
    let token: string;
    beforeAll(async () => {
      token = (await api.register('Idem User')).token;
    });

    it('POST terautentikasi tanpa header → 400 IDEMPOTENCY_KEY_REQUIRED', async () => {
      const r = await api.post('/donor-profile', token, { isAnonymous: true }, { idem: false });
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    });

    it('replay: key & body sama → respons tersimpan identik + header Idempotent-Replayed; tidak membuat ulang', async () => {
      const key = randomUUID();
      const a = await api.post('/donor-profile', token, { isAnonymous: true }, { idem: key });
      expect(a.status).toBe(201);
      const b = await api.post('/donor-profile', token, { isAnonymous: true }, { idem: key });
      expect(b.status).toBe(201);
      expect(b.headers['idempotent-replayed']).toBe('true');
      expect(b.body).toEqual(a.body);
      // Tanpa idempotensi, panggilan kedua akan 409 DUPLICATE (profil sudah ada):
      const c = await api.post('/donor-profile', token, { isAnonymous: true });
      expect(c.status).toBe(409);
      const n = await t.db.selectFrom('donor_profiles').select(t.db.fn.countAll<string>().as('n')).executeTakeFirstOrThrow();
      expect(Number(n.n)).toBeGreaterThanOrEqual(1);
    });

    it('key sama dengan body berbeda → 422 IDEMPOTENCY_KEY_REUSED', async () => {
      const key = randomUUID();
      const u = (await api.register('Idem User 2')).token;
      expect((await api.post('/donor-profile', u, { isAnonymous: true }, { idem: key })).status).toBe(201);
      const r = await api.post('/donor-profile', u, { isAnonymous: false }, { idem: key });
      expect(r.status).toBe(422);
      expect(r.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    });

    it('permintaan gagal tidak disimpan → key sama dapat diulang setelah diperbaiki', async () => {
      const key = randomUUID();
      const u = (await api.register('Idem User 3')).token;
      const bad = await api.post('/donor-profile', u, { isAnonymous: 'bukan-boolean' }, { idem: key });
      expect(bad.status).toBe(400);
      const good = await api.post('/donor-profile', u, { isAnonymous: true }, { idem: key });
      expect(good.status).toBe(201);
    });
  });
});
