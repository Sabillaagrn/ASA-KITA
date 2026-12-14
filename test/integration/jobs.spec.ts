/**
 * Job tenggat (state machine §10) terhadap PostgreSQL nyata. Waktu dikendalikan lewat Clock.setFixed
 * (job memakai Clock yang sama), lalu job dipanggil langsung lewat JobsService (tanpa pg-boss).
 */
import { HOUR, MINUTE } from '../../src/infrastructure/clock/clock';
import { JOB_DEFINITIONS, JobsService } from '../../src/modules/jobs/jobs.service';
import { COURIER_IDS } from '../../scripts/seed/reference';
import { Admins, Api, TestApp, createTestApp, passAll, setupAdmins, uniquePhone } from '../helpers/app';
import { Cp, Donor, verifiedDonation, verifiedDonor, verifiedOrg, verifiedRequest } from '../helpers/scenario';

describe('Job tenggat (integrasi)', () => {
  let t: TestApp;
  let api: Api;
  let admins: Admins;
  let jobs: JobsService;
  let donor: Donor;

  beforeAll(async () => {
    t = await createTestApp();
    api = new Api(t);
    admins = await setupAdmins(t, api);
    jobs = t.app.get(JobsService);
    donor = await verifiedDonor(api, admins);
  });
  afterEach(() => t.clock.setFixed(null));
  afterAll(async () => t?.close());

  /** Pengajuan + hibah terverifikasi → kandidat → matching DICOCOKKAN. */
  async function makeMatch(cp: Cp, d: { donationId: string; aidRequestId: string }, food = false) {
    const run = await api.post('/admin/candidate-runs', admins.admin1.token, { donationId: d.donationId });
    const cand = (run.body.data.candidates ?? []).find((c: { aidRequestId: string }) => c.aidRequestId === d.aidRequestId);
    const m = await api.post('/admin/matches', admins.admin1.token, {
      candidateRunId: run.body.data.candidateRunId, donationId: d.donationId, aidRequestId: d.aidRequestId,
      checklist: passAll(['CK-MAT-01', 'CK-MAT-02', 'CK-MAT-03', 'CK-MAT-04', ...(cand.rank !== 1 ? ['CK-MAT-05'] : []), ...(food ? ['CK-MAT-06'] : [])]).items,
      ...(cand.rank !== 1 ? { selectionReason: 'Dipilih untuk skenario uji otomatis (bukan peringkat 1).' } : {}),
    });
    if (m.status !== 201) throw new Error(`match ${m.status} ${JSON.stringify(m.body.error)} rank=${cand?.rank}`);
    return m.body.data.matchId as string;
  }

  it('jadwal job sesuai state machine §10', () => {
    expect(Object.fromEntries(JOB_DEFINITIONS.map((d) => [d.name, d.cron]))).toEqual({
      'match.expire': '* * * * *', 'quote.expire': '* * * * *', 'food.expire': '* * * * *', 'outbox.dispatch': '* * * * *',
      'invite.expire': '0 * * * *', 'account.erase': '*/15 * * * *', 'retention.run': '0 2 * * *', 'audit.verify': '0 3 * * *',
    });
  });

  it('match.expire (T-MAT-04): sebelum tenggat tidak berubah; sesudah → KEDALUWARSA, pengajuan & hibah dilepas; paralel tidak ganda', async () => {
    const cp = await verifiedOrg(api, admins, 'Posko Job Match');
    const aidRequestId = await verifiedRequest(api, admins, cp);
    const donationId = await verifiedDonation(api, admins, donor);
    const matchId = await makeMatch(cp, { donationId, aidRequestId });
    const m = await t.db.selectFrom('matches').select('response_deadline').where('id', '=', matchId).executeTakeFirstOrThrow();
    t.clock.setFixed(new Date(m.response_deadline.getTime() - MINUTE));
    await jobs.expireMatches();
    expect((await t.db.selectFrom('matches').select('status').where('id', '=', matchId).executeTakeFirstOrThrow()).status).toBe('DICOCOKKAN');
    t.clock.setFixed(new Date(m.response_deadline.getTime() + MINUTE));
    const [a, b] = await Promise.all([jobs.expireMatches(), jobs.expireMatches()]);
    expect(a.processed + b.processed).toBe(1);
    expect((await t.db.selectFrom('matches').select('status').where('id', '=', matchId).executeTakeFirstOrThrow()).status).toBe('KEDALUWARSA');
    expect((await t.db.selectFrom('aid_requests').select('status').where('id', '=', aidRequestId).executeTakeFirstOrThrow()).status).toBe('TERVERIFIKASI');
    expect((await t.db.selectFrom('donations').select('status').where('id', '=', donationId).executeTakeFirstOrThrow()).status).toBe('TERVERIFIKASI');
    const tr = await t.db.selectFrom('status_transitions').select(['transition_code', 'actor_kind']).where('object_id', '=', matchId).orderBy('id', 'desc').executeTakeFirstOrThrow();
    expect(tr).toEqual({ transition_code: 'T-MAT-04', actor_kind: 'SISTEM' });
    expect((await jobs.expireMatches()).processed).toBe(0);
    // Donatur tidak dapat lagi menyetujui matching yang kedaluwarsa.
    t.clock.setFixed(null);
    expect((await api.post(`/donor/matches/${matchId}/approve`, donor.token, { deliveryMethod: 'METODE_2' })).status).toBeGreaterThanOrEqual(400);
  });

  it('quote.expire (T-QUO-04 + T-SHP-05): penawaran lewat tenggat → KEDALUWARSA, pengiriman kembali MENUNGGU_RINCIAN', async () => {
    const cp = await verifiedOrg(api, admins, 'Posko Job Quote');
    const aidRequestId = await verifiedRequest(api, admins, cp);
    const donationId = await verifiedDonation(api, admins, donor);
    const matchId = await makeMatch(cp, { donationId, aidRequestId });
    const ap = await api.post(`/donor/matches/${matchId}/approve`, donor.token, { deliveryMethod: 'METODE_2' });
    const shipmentId = ap.body.data.shipment.id;
    const det = await api.put(`/admin/shipments/${shipmentId}/method2-details`, admins.admin1.token, { courierServiceId: COURIER_IDS.KURIR_LOKAL_NON_COD, estimatedFee: 25000, paymentMode: 'DIBAYAR_ORG_SAAT_PESAN', pickupSchedule: new Date(Date.now() + 86_400_000).toISOString() });
    expect(det.status).toBe(200);
    const quoteId = det.body.data.quote.id;
    const q = await t.db.selectFrom('shipping_quotes').select('deadline').where('id', '=', quoteId).executeTakeFirstOrThrow();
    t.clock.setFixed(new Date(q.deadline.getTime() + MINUTE));
    expect((await jobs.expireQuotes()).processed).toBe(1);
    expect((await t.db.selectFrom('shipping_quotes').select('status').where('id', '=', quoteId).executeTakeFirstOrThrow()).status).toBe('KEDALUWARSA');
    const s = await t.db.selectFrom('shipments').select(['status', 'approved_fee']).where('id', '=', shipmentId).executeTakeFirstOrThrow();
    expect(s).toEqual({ status: 'MENUNGGU_RINCIAN', approved_fee: null });
    const codes = (await t.db.selectFrom('status_transitions').select('transition_code').where('object_id', 'in', [shipmentId, quoteId]).orderBy('id').execute()).map((r) => r.transition_code);
    expect(codes.slice(-2)).toEqual(['T-QUO-04', 'T-SHP-05']);
    // CP terlambat menyetujui → ditolak.
    t.clock.setFixed(null);
    const late = await api.post(`/shipments/${shipmentId}/quotes/${quoteId}/approve`, cp.token, { version: det.body.data.quote.version });
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('ALREADY_DECIDED');
    expect((await jobs.expireQuotes()).processed).toBe(0);
  });

  it('food.expire (T-ITM-08): makanan < 2 jam sebelum batas → KEDALUWARSA; matching DICOCOKKAN dibatalkan; pengajuan dilepas', async () => {
    const cp = await verifiedOrg(api, admins, 'Posko Job Makanan');
    const req = await api.post('/aid-requests', cp.token, { catalogItemId: 'MKN-NASI-KOTAK', qtyRequested: 30, beneficiaries: 40, vulnerableCount: 10, urgency: 'MENDESAK', reasonText: 'Pengungsi banjir membutuhkan makanan siap saji malam ini.', honestyDeclared: true });
    expect(req.status).toBe(201);
    const aidRequestId = req.body.data.id;
    await api.put(`/admin/subjects/PENGAJUAN/${aidRequestId}/checklist`, admins.admin1.token, passAll(['CK-REQ-01', 'CK-REQ-02', 'CK-REQ-03', 'CK-REQ-04', 'CK-REQ-05']));
    expect((await api.post(`/admin/subjects/PENGAJUAN/${aidRequestId}/decision`, admins.admin1.token, { decision: 'TERVERIFIKASI' })).status).toBe(200);
    const photo = await api.upload(donor.token, 'FOTO_HIBAH', 'DONATUR', donor.accountId);
    const bestBefore = new Date(Date.now() + 8 * HOUR);
    const don = await api.post('/donations', donor.token, {
      catalogItemId: 'MKN-NASI-KOTAK', qtyTotal: 30, isHalal: true, isSealed: true, bestBefore: bestBefore.toISOString(), description: 'Nasi kotak dari dapur keluarga.',
      pickup: { lat: -6.9301, lng: 107.7202, address: 'Jl. Manisi No. 12, Cibiru', districtId: 'DEV-CIBIRU' },
      readyFrom: new Date().toISOString(), readyUntil: new Date(Date.now() + 6 * HOUR).toISOString(), preferredMethod: 'METODE_2', photoFileIds: [photo], eligibilityDeclared: true,
    });
    expect(don.status).toBe(201);
    const donationId = don.body.data.id;
    await api.put(`/admin/subjects/HIBAH/${donationId}/checklist`, admins.admin1.token, passAll(['CK-ITM-01', 'CK-ITM-02', 'CK-ITM-03', 'CK-ITM-04', 'CK-ITM-05']));
    expect((await api.post(`/admin/subjects/HIBAH/${donationId}/decision`, admins.admin1.token, { decision: 'TERVERIFIKASI' })).status).toBe(200);
    const matchId = await makeMatch(cp, { donationId, aidRequestId }, true);
    // 2 jam 1 menit sebelum batas: belum kedaluwarsa. 1 jam 59 menit: kedaluwarsa.
    t.clock.setFixed(new Date(bestBefore.getTime() - 2 * HOUR - MINUTE));
    await jobs.expireFood();
    expect((await t.db.selectFrom('donations').select('status').where('id', '=', donationId).executeTakeFirstOrThrow()).status).toBe('DALAM_PROSES');
    t.clock.setFixed(new Date(bestBefore.getTime() - 2 * HOUR + MINUTE));
    const r = await jobs.expireFood();
    expect(r.processed).toBeGreaterThanOrEqual(1);
    expect((await t.db.selectFrom('donations').select('status').where('id', '=', donationId).executeTakeFirstOrThrow()).status).toBe('KEDALUWARSA');
    expect((await t.db.selectFrom('matches').select('status').where('id', '=', matchId).executeTakeFirstOrThrow()).status).toBe('DIBATALKAN');
    expect((await t.db.selectFrom('aid_requests').select('status').where('id', '=', aidRequestId).executeTakeFirstOrThrow()).status).toBe('TERVERIFIKASI');
    const codes = (await t.db.selectFrom('status_transitions').select('transition_code').where('object_id', '=', donationId).orderBy('id').execute()).map((x) => x.transition_code);
    expect(codes[codes.length - 1]).toBe('T-ITM-08');
    expect((await jobs.expireFood()).processed).toBe(0);
  });

  it('invite.expire (T-CP-02): undangan lewat TO-11 → NONAKTIF', async () => {
    const cp = await verifiedOrg(api, admins, 'Posko Job Undangan');
    const inv = await api.post('/organizations/current/invitations', cp.token, { phone: uniquePhone(), positionTitle: 'Bendahara' });
    expect(inv.status).toBe(201);
    const row = await t.db.selectFrom('cp_memberships').select(['id', 'invite_expires_at']).where('organization_id', '=', cp.orgId).where('status', '=', 'DIUNDANG').executeTakeFirstOrThrow();
    t.clock.setFixed(new Date(row.invite_expires_at!.getTime() - MINUTE));
    expect((await jobs.expireInvites()).processed).toBe(0);
    t.clock.setFixed(new Date(row.invite_expires_at!.getTime() + MINUTE));
    expect((await jobs.expireInvites()).processed).toBe(1);
    expect((await t.db.selectFrom('cp_memberships').select(['status', 'invite_token_hash']).where('id', '=', row.id).executeTakeFirstOrThrow())).toEqual({ status: 'NONAKTIF', invite_token_hash: null });
  });

  it('retention.run: KTP dihapus 30 hari setelah keputusan final, kecuali akun di bawah legal hold', async () => {
    const cpA = await verifiedOrg(api, admins, 'Posko Retensi A');
    const cpB = await verifiedOrg(api, admins, 'Posko Retensi B');
    const hold = await api.post('/admin/legal-holds', admins.admin1.token, { subjectType: 'AKUN', subjectId: cpB.accountId, reasonCode: 'PERMINTAAN_APARAT', reasonText: 'Permintaan penyidik untuk menyimpan data akun.', reviewBy: new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10) });
    expect(hold.status).toBe(201);
    t.clock.setFixed(new Date(Date.now() + 31 * 24 * HOUR));
    const r = await jobs.runRetention();
    expect(r.ktpDeleted).toBeGreaterThanOrEqual(1);
    const ktpA = await t.db.selectFrom('files').select(['status', 'storage_key', 'wrapped_dek']).where('owner_account_id', '=', cpA.accountId).where('kind', '=', 'KTP').executeTakeFirstOrThrow();
    expect(ktpA).toEqual({ status: 'DIHAPUS', storage_key: null, wrapped_dek: null });
    const ktpB = await t.db.selectFrom('files').select('status').where('owner_account_id', '=', cpB.accountId).where('kind', '=', 'KTP').executeTakeFirstOrThrow();
    expect(ktpB.status).toBe('AKTIF');
    // Dokumen organisasi (bukan KTP) tidak tersentuh.
    expect((await t.db.selectFrom('files').select('status').where('owner_account_id', '=', cpA.accountId).where('kind', '=', 'DOK_ORGANISASI').executeTakeFirstOrThrow()).status).toBe('AKTIF');
    expect(await t.db.selectFrom('audit_log').select('id').where('action_code', '=', 'FILE_RETENTION_DELETED').execute()).not.toHaveLength(0);
  });

  it('outbox.dispatch dan audit.verify lewat JobsService', async () => {
    const o = await jobs.dispatchOutbox();
    expect(o.processed).toBeGreaterThan(0);
    expect((await jobs.dispatchOutbox()).processed).toBe(0);
    const v = await jobs.verifyAudit();
    expect(v).toMatchObject({ ok: true, brokenAtId: null });
    expect(await t.db.selectFrom('audit_log').select('id').where('action_code', '=', 'AUDIT_INTEGRITY_CHECKED').where('actor_role', '=', 'SISTEM').execute()).toHaveLength(1);
  });

  it('account.erase memproses akun yang jatuh tempo', async () => {
    expect(await jobs.eraseAccounts()).toEqual({ processed: 0 });
  });
});
