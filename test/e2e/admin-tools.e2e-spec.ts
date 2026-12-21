/**
 * E2E alat Admin di konsol: membatalkan matching yang belum dijawab Donatur (T-MAT-06) dan
 * mengalihkan CP Utama yang tidak aktif lagi (FR-119, wajib step-up segar).
 */
import { MINUTE } from '../../src/infrastructure/clock/clock';
import { Admins, Api, TestApp, createTestApp, passAll, setupAdmins, uniquePhone } from '../helpers/app';
import { Cp, verifiedDonation, verifiedDonor, verifiedOrg, verifiedRequest } from '../helpers/scenario';

describe('Alat Admin (e2e)', () => {
  let t: TestApp;
  let api: Api;
  let admins: Admins;
  let cp: Cp;

  beforeAll(async () => {
    t = await createTestApp();
    api = new Api(t);
    admins = await setupAdmins(t, api);
    cp = await verifiedOrg(api, admins, 'Posko Alat Admin');
  });
  afterAll(async () => t?.close());

  it('Admin membatalkan matching DICOCOKKAN: hibah & pengajuan kembali TERVERIFIKASI, keluar dari daftar menunggu', async () => {
    const a = admins.admin1.token;
    const donor = await verifiedDonor(api, admins);
    const reqId = await verifiedRequest(api, admins, cp);
    const donationId = await verifiedDonation(api, admins, donor);
    const run = await api.post('/admin/candidate-runs', a, { donationId });
    expect(run.status).toBe(201);
    const m = await api.post('/admin/matches', a, { candidateRunId: run.body.data.candidateRunId, donationId, aidRequestId: reqId, checklist: passAll(['CK-MAT-01', 'CK-MAT-02', 'CK-MAT-03', 'CK-MAT-04']).items });
    expect(m.status).toBe(201);
    const matchId = m.body.data.matchId;

    const pending = await api.get('/admin/matches', a);
    expect(pending.body.data.map((x: { matchId: string }) => x.matchId)).toContain(matchId);

    const tooShort = await api.post(`/admin/matches/${matchId}/cancel`, a, { reason: 'x' });
    expect(tooShort.status).toBe(400);
    const r = await api.post(`/admin/matches/${matchId}/cancel`, a, { reason: 'Organisasi melaporkan kebutuhan sudah terpenuhi pihak lain.' });
    expect(r.status).toBe(200);
    expect(r.body.data).toEqual({ matchId, status: 'DIBATALKAN' });

    const req = await t.db.selectFrom('aid_requests').select('status').where('id', '=', reqId).executeTakeFirstOrThrow();
    const don = await t.db.selectFrom('donations').select('status').where('id', '=', donationId).executeTakeFirstOrThrow();
    expect(req.status).toBe('TERVERIFIKASI');
    expect(don.status).toBe('TERVERIFIKASI');
    const after = await api.get('/admin/matches', a);
    expect(after.body.data.map((x: { matchId: string }) => x.matchId)).not.toContain(matchId);
    const cancelled = await api.get('/admin/matches?status=DIBATALKAN', a);
    expect(cancelled.body.data.map((x: { matchId: string }) => x.matchId)).toContain(matchId);

    const again = await api.post(`/admin/matches/${matchId}/cancel`, a, { reason: 'Coba batalkan dua kali.' });
    expect(again.body.error.code).toBe('TRANSITION_NOT_ALLOWED');
  });

  it('CP Utama menyerahkan perannya sendiri: tanpa step-up → STEP_UP_REQUIRED, setelah OTP → berhasil', async () => {
    const a = admins.admin1.token;
    const org = await verifiedOrg(api, admins, 'Posko Serah Peran');
    const opPhone = uniquePhone();
    expect((await api.post('/organizations/current/invitations', org.token, { phone: opPhone, positionTitle: 'Bendahara' })).status).toBe(201);
    const link: string = t.sender.lastTo(opPhone, 'UNDANGAN_CP')!.params.link;
    const op = await api.register('Calon CP Utama', opPhone);
    const acc = await api.post(`/invitations/${link.split('/').pop()}/accept`, op.token, {});
    const opId: string = acc.body.data.membershipId;
    await api.upload(op.token, 'KTP', 'CP', opId);
    await api.upload(op.token, 'SURAT_CP', 'CP', opId);
    await api.post('/organizations/current/members/me/submit', op.token, {});
    await api.put(`/admin/subjects/CP/${opId}/checklist`, a, passAll(['CK-CP-01', 'CK-CP-02', 'CK-CP-03', 'CK-CP-04']));
    expect((await api.post(`/admin/subjects/CP/${opId}/decision`, a, { decision: 'TERVERIFIKASI' })).status).toBe(200);

    const first = await api.post('/organizations/current/primary-transfer', org.token, { targetMembershipId: opId });
    expect(first.status).toBe(403);
    expect(first.body.error.code).toBe('STEP_UP_REQUIRED');
    const ch = await api.post('/auth/step-up/request', org.token, {}, { idem: false });
    expect(ch.status).toBeLessThan(300);
    const up = await api.post('/auth/step-up', org.token, { otpChallengeId: ch.body.data.otpChallengeId, code: api.otp(org.phone, 'OTP_STEP_UP') }, { idem: false });
    expect(up.status).toBe(200);
    const ok = await api.post('/organizations/current/primary-transfer', up.body.data.token, { targetMembershipId: opId });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toEqual({ organizationId: org.orgId, newPrimaryMembershipId: opId, previousPrimaryMembershipId: org.membershipId });
  });

  it('Admin mengalihkan CP Utama hanya bila akunnya tidak aktif, ke CP Operasional terverifikasi, dengan step-up segar', async () => {
    const a = admins.admin1.token;
    // CP Utama mengundang CP Operasional; undangan diterima, berkas dikirim, Admin memverifikasi.
    const opPhone = uniquePhone();
    expect((await api.post('/organizations/current/invitations', cp.token, { phone: opPhone, positionTitle: 'Koordinator logistik' })).status).toBe(201);
    const link: string = t.sender.lastTo(opPhone, 'UNDANGAN_CP')!.params.link;
    const op = await api.register('CP Operasional Uji', opPhone);
    const acc = await api.post(`/invitations/${link.split('/').pop()}/accept`, op.token, {});
    expect(acc.status).toBe(200);
    const opMembershipId: string = acc.body.data.membershipId;
    await api.upload(op.token, 'KTP', 'CP', opMembershipId);
    await api.upload(op.token, 'SURAT_CP', 'CP', opMembershipId);
    expect((await api.post('/organizations/current/members/me/submit', op.token, {})).status).toBe(200);
    await api.put(`/admin/subjects/CP/${opMembershipId}/checklist`, a, passAll(['CK-CP-01', 'CK-CP-02', 'CK-CP-03', 'CK-CP-04']));
    expect((await api.post(`/admin/subjects/CP/${opMembershipId}/decision`, a, { decision: 'TERVERIFIKASI' })).status).toBe(200);

    const reason = 'CP Utama tidak aktif lagi; dikonfirmasi lewat telepon.';
    const whileActive = await api.post(`/admin/organizations/${cp.orgId}/primary-transfer`, a, { targetMembershipId: opMembershipId, reason });
    expect(whileActive.body.error.code).toBe('TRANSITION_NOT_ALLOWED');

    // Akun CP Utama dinonaktifkan (mis. pindah domisili).
    await t.db.updateTable('accounts').set({ status: 'NONAKTIF' }).where('id', '=', cp.accountId).execute();
    const members = await api.get(`/admin/organizations/${cp.orgId}/members`, a);
    expect(members.body.data.members).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ membershipId: cp.membershipId, role: 'PRIMARY', accountStatus: 'NONAKTIF' }),
        expect.objectContaining({ membershipId: opMembershipId, role: 'OPERATIONAL', status: 'TERVERIFIKASI', accountStatus: 'AKTIF' }),
      ]),
    );

    // Step-up lebih dari 15 menit lalu → STEP_UP_REQUIRED (FE meminta OTP lalu mengulang).
    t.clock.setFixed(new Date(Date.now() + 16 * MINUTE));
    try {
      const stale = await api.post(`/admin/organizations/${cp.orgId}/primary-transfer`, a, { targetMembershipId: opMembershipId, reason });
      expect(stale.status).toBe(403);
      expect(stale.body.error.code).toBe('STEP_UP_REQUIRED');
    } finally {
      t.clock.setFixed(null);
    }

    expect((await api.post(`/admin/organizations/${cp.orgId}/primary-transfer`, a, { targetMembershipId: opMembershipId, reason: 'pendek' })).status).toBe(400);
    const ok = await api.post(`/admin/organizations/${cp.orgId}/primary-transfer`, a, { targetMembershipId: opMembershipId, reason });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toEqual({ organizationId: cp.orgId, newPrimaryMembershipId: opMembershipId, previousPrimaryMembershipId: cp.membershipId });
    const roles = await t.db.selectFrom('cp_memberships').select(['id', 'role']).where('organization_id', '=', cp.orgId).execute();
    expect(Object.fromEntries(roles.map((x) => [x.id, x.role]))).toMatchObject({ [opMembershipId]: 'PRIMARY', [cp.membershipId]: 'OPERATIONAL' });
    const audit = await t.db.selectFrom('audit_log').select('action_code').where('action_code', '=', 'CP_PRIMARY_TRANSFERRED').where('object_ref', '=', cp.orgId).execute();
    expect(audit).toHaveLength(1);
  });
});
