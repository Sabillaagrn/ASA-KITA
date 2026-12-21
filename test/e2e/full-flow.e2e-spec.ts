/**
 * E2E alur penuh (UC utama SKPL): organisasi → verifikasi CP & organisasi → pengajuan → verifikasi →
 * Donatur + hibah → verifikasi → kandidat → matching (konkurensi) → Donatur setuju Metode 2 →
 * rincian Admin + penawaran ongkir → CP setuju → pemesanan kurir → dispatch → konfirmasi terima → selesai.
 * Sekaligus menguji: CpShipmentView tanpa data Donatur (FR-136), audit akses berkas (FR-072),
 * KU-5 (sisa hibah 30 setelah SELESAI), dan verifikasi rantai audit (FR-073).
 */
import { AuditService } from '../../src/modules/audit/audit.service';
import { COURIER_IDS } from '../../scripts/seed/reference';
import { Admins, Api, PDF_MIN, PNG_1PX, TestApp, createTestApp, passAll, setupAdmins } from '../helpers/app';

const ORG_LAT = -6.93712;
const ORG_LNG = 107.71806;
const PICKUP = { lat: -6.9301, lng: 107.7202, address: 'Jl. Manisi No. 12, Cibiru (alamat rahasia Donatur)', districtId: 'DEV-CIBIRU' };

describe('Alur penuh hibah Metode 2 (e2e)', () => {
  let t: TestApp;
  let api: Api;
  let admins: Admins;
  const cp: { token: string; accountId: string; phone: string; orgId: string; membershipId: string; ktpFileId: string } = {} as any;
  const donor: { token: string; accountId: string; phone: string; name: string } = {} as any;
  let aidRequestId: string;
  let donationId: string;
  let runId: string;
  let matchId: string;
  let shipmentId: string;
  let quote: { id: string; version: number };

  beforeAll(async () => {
    t = await createTestApp();
    api = new Api(t);
    admins = await setupAdmins(t, api);
  });
  afterAll(async () => t?.close());

  it('1. CP Utama mendaftar organisasi (DRAF) dan mengunggah berkas', async () => {
    Object.assign(cp, await api.register('Rina CP Utama'));
    const r = await api.post('/organizations', cp.token, {
      name: 'Posko Peduli RW 05 Uji', categoryCode: 'DAPUR_UMUM_POSKO', addressLine: 'Jl. Cibiru Hilir No. 5, RT 02/RW 05', districtId: 'DEV-CIBIRU',
      lat: ORG_LAT, lng: ORG_LNG, description: 'Dapur umum warga terdampak banjir.', positionTitle: 'Ketua Posko',
    });
    expect(r.status).toBe(201);
    expect(r.body.data.status).toBe('DRAF');
    cp.orgId = r.body.data.organizationId;
    cp.membershipId = r.body.data.membershipId;

    const early = await api.post('/organizations/current/submit', cp.token, {});
    expect(early.status).toBe(422);
    expect(early.body.error.code).toBe('EVIDENCE_REQUIRED');

    await api.upload(cp.token, 'DOK_ORGANISASI', 'ORGANISASI', cp.orgId, PDF_MIN, 'application/pdf');
    cp.ktpFileId = await api.upload(cp.token, 'KTP', 'CP', cp.membershipId);
    await api.upload(cp.token, 'SURAT_CP', 'CP', cp.membershipId, PDF_MIN, 'application/pdf');
    const ktp = await t.db.selectFrom('files').select(['encryption', 'wrapped_dek', 'sensitivity']).where('id', '=', cp.ktpFileId).executeTakeFirstOrThrow();
    expect(ktp).toMatchObject({ encryption: 'ENVELOPE', sensitivity: 'TINGGI' });
    expect(ktp.wrapped_dek).not.toBeNull();

    const s = await api.post('/organizations/current/submit', cp.token, {});
    expect(s.status).toBe(200);
    expect(s.body.data).toMatchObject({ status: 'MENUNGGU_VERIFIKASI', membershipStatus: 'MENUNGGU_VERIFIKASI' });
  });

  it('2. Admin memverifikasi CP lalu organisasi (BR-19: CP Utama harus terverifikasi dulu)', async () => {
    const a = admins.admin1.token;
    const q = await api.get('/admin/queues/ORGANISASI', a);
    expect(q.body.data.map((x: { id: string }) => x.id)).toContain(cp.orgId);

    expect((await api.put(`/admin/subjects/ORGANISASI/${cp.orgId}/checklist`, a, passAll(['CK-ORG-01', 'CK-ORG-02', 'CK-ORG-03', 'CK-ORG-04']))).status).toBe(200);
    const tooEarly = await api.post(`/admin/subjects/ORGANISASI/${cp.orgId}/decision`, a, { decision: 'TERVERIFIKASI' });
    expect(tooEarly.status).toBe(422);
    expect(tooEarly.body.error.code).toBe('PRIMARY_CP_NOT_VERIFIED');

    const incomplete = await api.post(`/admin/subjects/CP/${cp.membershipId}/decision`, a, { decision: 'TERVERIFIKASI' });
    expect(incomplete.status).toBe(422);
    expect(incomplete.body.error.code).toBe('CHECKLIST_INCOMPLETE');

    expect((await api.put(`/admin/subjects/CP/${cp.membershipId}/checklist`, a, passAll(['CK-CP-01', 'CK-CP-02', 'CK-CP-03', 'CK-CP-04']))).status).toBe(200);
    expect((await api.post(`/admin/subjects/CP/${cp.membershipId}/decision`, a, { decision: 'TERVERIFIKASI' })).body.data.status).toBe('TERVERIFIKASI');
    const org = await api.post(`/admin/subjects/ORGANISASI/${cp.orgId}/decision`, a, { decision: 'TERVERIFIKASI' });
    expect(org.status).toBe(200);
    expect(org.body.data.status).toBe('TERVERIFIKASI');
  });

  it('3. Akses berkas KTP oleh Admin: wajib izin + tujuan, URL sementara, setiap akses diaudit (FR-072)', async () => {
    const noPerm = await api.get(`/files/${cp.ktpFileId}/view-url?purposeCode=VERIFIKASI&purposeText=Pemeriksaan%20KTP%20CP%20Utama`, admins.admin2.token);
    expect(noPerm.status).toBe(403);
    expect(noPerm.body.error.code).toBe('PERMISSION_REQUIRED');
    const noPurpose = await api.get(`/files/${cp.ktpFileId}/view-url?purposeCode=VERIFIKASI`, admins.admin1.token);
    expect(noPurpose.status).toBe(400);

    const before = await t.db.selectFrom('audit_log').select('id').where('action_code', '=', 'FILE_ACCESSED').where('object_ref', '=', cp.ktpFileId).execute();
    const ok = await api.get(`/files/${cp.ktpFileId}/view-url?purposeCode=VERIFIKASI&purposeText=Pemeriksaan%20KTP%20CP%20Utama`, admins.admin1.token);
    expect(ok.status).toBe(200);
    expect(ok.body.data.url).toContain('/api/v1/files/blob/');
    const after = await t.db.selectFrom('audit_log').select(['id', 'actor_role', 'reason_code', 'change_ref']).where('action_code', '=', 'FILE_ACCESSED').where('object_ref', '=', cp.ktpFileId).execute();
    expect(after.length).toBe(before.length + 1);
    const entry = after[after.length - 1];
    expect(entry).toMatchObject({ actor_role: 'ADMIN', reason_code: 'VERIFIKASI' });
    const ch = await t.db.selectFrom('change_history').select(['free_text', 'subject_account_ids']).where('id', '=', entry.change_ref!).executeTakeFirstOrThrow();
    expect(ch.free_text).toEqual({ purpose: 'Pemeriksaan KTP CP Utama' });
    expect(ch.subject_account_ids).toEqual([cp.accountId]);

    // Isi berkas didekripsi server-side dan identik dengan yang diunggah (PNG tanpa metadata).
    const path = new URL(ok.body.data.url).pathname;
    const blob = await api.call('get', path.replace('/api/v1', ''), null).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(blob.status).toBe(200);
    expect(Buffer.compare(blob.body as Buffer, PNG_1PX)).toBe(0);
    expect(blob.headers['cache-control']).toBe('no-store');

    // Pemilik melihat riwayat akses tanpa identitas Admin.
    const hist = await api.get('/me/file-access-history', cp.token);
    expect(hist.body.data[0]).toEqual({ at: expect.any(String), accessorRole: 'Admin', purposeCategory: 'VERIFIKASI', fileKind: 'KTP' });
    expect(JSON.stringify(hist.body)).not.toContain(admins.admin1.id);
  });

  it('4. CP membuat pengajuan (filter kata terlarang) dan Admin memverifikasi → skor snapshot', async () => {
    const draft = { catalogItemId: 'BRG-SELIMUT', qtyRequested: 20, beneficiaries: 40, vulnerableCount: 37, urgency: 'MENDESAK', honestyDeclared: true };
    const blocked = await api.post('/aid-requests', cp.token, { ...draft, reasonText: 'Mohon bantuan, ini katadummyterlarang untuk diuji.' });
    expect(blocked.status).toBe(422);
    expect(blocked.body.error).toMatchObject({ code: 'BLOCKED_WORDS', details: { words: ['katadummyterlarang'] } });

    const r = await api.post('/aid-requests', cp.token, { ...draft, reasonText: 'Warga terdampak banjir membutuhkan selimut, banyak lansia dan balita.' });
    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({ status: 'DIAJUKAN', displayStep: { step: 1 }, quota: { active: 1, limit: 2 } });
    aidRequestId = r.body.data.id;

    const a = admins.admin1.token;
    await api.put(`/admin/subjects/PENGAJUAN/${aidRequestId}/checklist`, a, passAll(['CK-REQ-01', 'CK-REQ-02', 'CK-REQ-03', 'CK-REQ-04', 'CK-REQ-05']));
    const d = await api.post(`/admin/subjects/PENGAJUAN/${aidRequestId}/decision`, a, { decision: 'TERVERIFIKASI' });
    expect(d.status).toBe(200);
    // Hari 0, n90 0: U=100, K=round(92,5)=93, L=0, P=100 → 35 + 23,25 + 0 + 20 = 78,25 → 78,3 → 78
    expect(d.body.data.score).toMatchObject({ sStored: '78.3', sDisplay: 78 });

    const detail = await api.get(`/aid-requests/${aidRequestId}`, cp.token);
    expect(detail.body.data).toMatchObject({ status: 'TERVERIFIKASI', displayStep: { step: 2 }, score: { sStored: '78.3', sDisplay: 78 } });
  });

  it('5. Donatur (anonim) didaftarkan & diverifikasi, lalu mendaftarkan hibah 50 lembar (Metode 2)', async () => {
    Object.assign(donor, await api.register('Hamba Allah Penyumbang'));
    donor.name = 'Hamba Allah Penyumbang';
    expect((await api.post('/donor-profile', donor.token, { isAnonymous: true })).status).toBe(201);
    const a = admins.admin1.token;
    await api.put(`/admin/subjects/DONATUR/${donor.accountId}/checklist`, a, passAll(['CK-DON-01', 'CK-DON-02', 'CK-DON-03', 'CK-DON-04']));
    expect((await api.post(`/admin/subjects/DONATUR/${donor.accountId}/decision`, a, { decision: 'TERVERIFIKASI' })).body.data.status).toBe('TERVERIFIKASI');

    const photo = await api.upload(donor.token, 'FOTO_HIBAH', 'DONATUR', donor.accountId);
    const now = Date.now();
    const r = await api.post('/donations', donor.token, {
      catalogItemId: 'BRG-SELIMUT', qtyTotal: 50, condition: 'BARU', description: 'Selimut tebal baru.', pickup: PICKUP,
      readyFrom: new Date(now).toISOString(), readyUntil: new Date(now + 5 * 86_400_000).toISOString(), preferredMethod: 'METODE_2', photoFileIds: [photo], eligibilityDeclared: true,
    });
    expect(r.status).toBe(201);
    donationId = r.body.data.id;
    await api.put(`/admin/subjects/HIBAH/${donationId}/checklist`, a, passAll(['CK-ITM-01', 'CK-ITM-02', 'CK-ITM-04', 'CK-ITM-05']));
    expect((await api.post(`/admin/subjects/HIBAH/${donationId}/decision`, a, { decision: 'TERVERIFIKASI' })).body.data.status).toBe('TERVERIFIKASI');
  });

  it('6. Kandidat: pengajuan lolos E1–E8, peringkat 1, alokasi 20 (KU-5), skor string desimal', async () => {
    const r = await api.post('/admin/candidate-runs', admins.admin1.token, { donationId });
    expect(r.status).toBe(201);
    runId = r.body.data.candidateRunId;
    expect(r.body.data.algorithmVersion).toBe('score-v1');
    expect(r.body.data.candidates).toHaveLength(1);
    const c = r.body.data.candidates[0];
    expect(c).toMatchObject({ rank: 1, recommended: true, aidRequestId, allocationQty: 20, score: { sStored: '78.3', sDisplay: 78, u: 100, k: 93, l: 0, p: 100 } });
    expect(c.distanceKm).toMatch(/^\d+\.\d$/);
    // Kandidat untuk Admin tidak memuat nama organisasi (hanya kategori & kecamatan).
    expect(c.organization).toEqual({ category: 'Dapur umum/Posko bencana', districtName: 'Cibiru' });
  });

  it('7. Konkurensi: dua POST /admin/matches paralel untuk pasangan sama → tepat satu 201, satu 409', async () => {
    const body = { candidateRunId: runId, donationId, aidRequestId, checklist: passAll(['CK-MAT-01', 'CK-MAT-02', 'CK-MAT-03', 'CK-MAT-04']).items };
    const [r1, r2] = await Promise.all([api.post('/admin/matches', admins.admin1.token, body), api.post('/admin/matches', admins.admin2.token, body)]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);
    const loser = r1.status === 409 ? r1 : r2;
    expect(loser.body.error.code).toBe('ACTIVE_MATCH_EXISTS');
    matchId = (r1.status === 201 ? r1 : r2).body.data.matchId;
    const active = await t.db.selectFrom('matches').select('id').where('donation_id', '=', donationId).where('status', 'in', ['DICOCOKKAN', 'DISETUJUI_DONATUR']).execute();
    expect(active).toHaveLength(1);
    const st = await t.db.selectFrom('donations').select('status').where('id', '=', donationId).executeTakeFirstOrThrow();
    expect(st.status).toBe('DALAM_PROSES');
  });

  it('7b. Admin: daftar matching menunggu Donatur, cari ID/kode pendek/nama, dan lihat CP organisasi', async () => {
    const a = admins.admin1.token;
    const list = await api.get('/admin/matches', a);
    expect(list.status).toBe(200);
    expect(list.body.data.find((m: { matchId: string }) => m.matchId === matchId)).toMatchObject({ status: 'DICOCOKKAN', qtyAllocated: 20, organizationName: 'Posko Peduli RW 05 Uji', aidRequestId, donationId });
    const byCode = await api.get(`/admin/search?q=${encodeURIComponent('#PENG-' + aidRequestId.slice(-4).toUpperCase())}`, a);
    expect(byCode.status).toBe(200);
    expect(byCode.body.data.some((h: { type: string; id: string }) => h.type === 'PENGAJUAN' && h.id === aidRequestId)).toBe(true);
    expect(byCode.body.data.every((h: { type: string }) => h.type === 'PENGAJUAN')).toBe(true);
    const byUuid = await api.get(`/admin/search?q=${matchId}`, a);
    expect(byUuid.body.data).toEqual([expect.objectContaining({ type: 'MATCHING', id: matchId, status: 'DICOCOKKAN' })]);
    const byName = await api.get(`/admin/search?q=${encodeURIComponent('Peduli RW 05 Uji')}`, a);
    expect(byName.body.data).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'ORGANISASI', id: cp.orgId })]));
    const members = await api.get(`/admin/organizations/${cp.orgId}/members`, a);
    expect(members.status).toBe(200);
    expect(members.body.data.members).toEqual([expect.objectContaining({ membershipId: cp.membershipId, role: 'PRIMARY', status: 'TERVERIFIKASI', accountStatus: 'AKTIF' })]);
    expect(JSON.stringify(members.body)).not.toContain(cp.phone);
    const notAdmin = await api.get('/admin/search?q=abcd', cp.token);
    expect(notAdmin.status).toBe(403);
  });

  it('8. Donatur melihat matching (tanpa nama organisasi) dan menyetujui Metode 2', async () => {
    const list = await api.get('/donor/matches', donor.token);
    expect(list.body.data[0]).toMatchObject({ matchId, status: 'DICOCOKKAN', qtyAllocated: 20, sDisplay: 78, recipient: { category: 'Dapur umum/Posko bencana' } });
    expect(JSON.stringify(list.body)).not.toContain('Posko Peduli RW 05 Uji');
    const r = await api.post(`/donor/matches/${matchId}/approve`, donor.token, { deliveryMethod: 'METODE_2' });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ status: 'DISETUJUI_DONATUR', deliveryMethod: 'METODE_2', shipment: { status: 'MENUNGGU_RINCIAN' } });
    expect(r.body.data.recipient).toEqual({ category: 'Dapur umum/Posko bencana', districtName: 'Cibiru' });
    shipmentId = r.body.data.shipment.id;
    const again = await api.post(`/donor/matches/${matchId}/approve`, donor.token, { deliveryMethod: 'METODE_2' });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ALREADY_DECIDED');
  });

  it('9. Admin mengisi rincian Metode 2 → penawaran ongkir; jasa non-COD tidak boleh BAYAR_DI_TUJUAN', async () => {
    const base = { courierServiceId: COURIER_IDS.KURIR_LOKAL_NON_COD, estimatedFee: 25000, pickupSchedule: new Date(Date.now() + 86_400_000).toISOString(), feeBreakdown: 'Ongkir kurir lokal 25.000' };
    const cod = await api.put(`/admin/shipments/${shipmentId}/method2-details`, admins.admin1.token, { ...base, paymentMode: 'BAYAR_DI_TUJUAN' });
    expect(cod.status).toBe(400);
    const r = await api.put(`/admin/shipments/${shipmentId}/method2-details`, admins.admin1.token, { ...base, paymentMode: 'DIBAYAR_ORG_SAAT_PESAN' });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ status: 'MENUNGGU_PERSETUJUAN_ONGKIR', quote: { amount: 25000 } });
    quote = r.body.data.quote;
  });

  it('10. I-3: pengiriman berongkir tidak bisa maju tanpa penawaran DISETUJUI (trigger DB)', async () => {
    await expect(t.db.updateTable('shipments').set({ status: 'SIAP_DIKIRIM' }).where('id', '=', shipmentId).execute()).rejects.toThrow(/I-3/);
    const book = await api.post(`/admin/shipments/${shipmentId}/booking`, admins.admin1.token, { bookingRef: 'X-1', courierName: 'Kurir', courierContact: '+6281299990000', actualFee: 25000 });
    expect(book.status).toBe(409);
    expect(book.body.error.code).toBe('TRANSITION_NOT_ALLOWED');
  });

  it('11. CpShipmentView TIDAK memuat identitas/kontak/alamat/ID Donatur (FR-136)', async () => {
    const r = await api.get(`/shipments/${shipmentId}`, cp.token);
    expect(r.status).toBe(200);
    const s = JSON.stringify(r.body);
    for (const leak of [donor.accountId, donor.phone, donor.name, PICKUP.address, 'Hamba Allah', donationId, matchId]) expect(s).not.toContain(leak);
    expect(r.body.data).not.toHaveProperty('donationId');
    expect(r.body.data).not.toHaveProperty('matchId');
    expect(r.body.data).not.toHaveProperty('recipient');
    expect(r.body.data).not.toHaveProperty('courierContact');
    expect(r.body.data.donor).toEqual({ label: 'Donatur Anonim' });
    expect(r.body.data.pendingQuote).toMatchObject({ id: quote.id, amount: 25000, status: 'DIAJUKAN' });
    // Donatur dan Admin mendapat proyeksi berbeda.
    const asDonor = await api.get(`/shipments/${shipmentId}`, donor.token);
    expect(asDonor.body.data.recipient).toEqual({ category: 'Dapur umum/Posko bencana', districtName: 'Cibiru' });
    const asAdmin = await api.get(`/shipments/${shipmentId}`, admins.admin1.token);
    expect(asAdmin.body.data.recipient.organizationName).toBe('Posko Peduli RW 05 Uji');
  });

  it('12. CP menyetujui ongkir (optimistic version) → SIAP_DIKIRIM', async () => {
    const stale = await api.post(`/shipments/${shipmentId}/quotes/${quote.id}/approve`, cp.token, { version: quote.version + 5 });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
    const r = await api.post(`/shipments/${shipmentId}/quotes/${quote.id}/approve`, cp.token, { version: quote.version });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ quoteStatus: 'DISETUJUI', shipmentStatus: 'SIAP_DIKIRIM' });
  });

  it('13. Admin memesan kurir (biaya aktual = disetujui) → KURIR_DIPESAN', async () => {
    const r = await api.post(`/admin/shipments/${shipmentId}/booking`, admins.admin1.token, { bookingRef: 'KRL-0001', courierName: 'Kurir Lokal Ujungberung', courierContact: '+6281299990000', actualFee: 25000, trackingNo: 'TRK-1' });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ status: 'KURIR_DIPESAN', bookedBy: 'ASA_KITA' });
  });

  it('14. Admin menandai dikirim dengan bukti kirim → DIKIRIM (CK-SHP-01..04 otomatis)', async () => {
    const noProof = await api.post(`/shipments/${shipmentId}/dispatch`, admins.admin1.token, { proofFileIds: [] });
    expect(noProof.status).toBe(400);
    const proof = await api.upload(admins.admin1.token, 'BUKTI_KIRIM', 'PENGIRIMAN', shipmentId);
    const r = await api.post(`/shipments/${shipmentId}/dispatch`, admins.admin1.token, { proofFileIds: [proof] });
    expect(r.status).toBe(200);
    expect(r.body.data.status).toBe('DIKIRIM');
    const ck = await t.db.selectFrom('checklist_results').select(['item_code', 'result']).where('subject_type', '=', 'PENGIRIMAN').where('subject_id', '=', shipmentId).orderBy('item_code').execute();
    expect(ck).toEqual([
      { item_code: 'CK-SHP-01', result: 'LOLOS' },
      { item_code: 'CK-SHP-02', result: 'LOLOS' },
      { item_code: 'CK-SHP-03', result: 'LOLOS' },
      { item_code: 'CK-SHP-04', result: 'TIDAK_BERLAKU' },
    ]);
    // CP organisasi penerima boleh melihat bukti kirim (aksesnya diaudit).
    expect((await api.get(`/files/${proof}/view-url`, cp.token)).status).toBe(200);
    // Batal setelah dikirim ditolak.
    const cancel = await api.post(`/shipments/${shipmentId}/cancel`, admins.admin1.token, { reasonCode: 'COBA_BATAL' });
    expect(cancel.status).toBe(409);
    expect(cancel.body.error.code).toBe('ALREADY_DISPATCHED');
  });

  it('15. CP mengonfirmasi penerimaan dengan bukti → DITERIMA', async () => {
    const photo = await api.upload(cp.token, 'BUKTI_TERIMA', 'PENGIRIMAN', shipmentId);
    const over = await api.post(`/shipments/${shipmentId}/receipt`, cp.token, { photoFileIds: [photo], qtyOk: true, fitOk: true, qtyReceived: 21 });
    expect(over.status).toBe(400);
    const r = await api.post(`/shipments/${shipmentId}/receipt`, cp.token, { photoFileIds: [photo], qtyOk: true, fitOk: true, qtyReceived: 20, rating: 5, prayer: 'Terima kasih, semoga berkah.', prayerPublic: true });
    expect(r.status).toBe(201);
    expect(r.body.data.status).toBe('DITERIMA');
  });

  it('16. Admin menyelesaikan (CK-SHP-05) → SELESAI; pengajuan TERPENUHI; hibah kembali TERVERIFIKASI dengan sisa 30 (KU-5)', async () => {
    const r = await api.post(`/admin/shipments/${shipmentId}/complete`, admins.admin1.token, { ckShp05: 'LOLOS' });
    expect(r.status).toBe(200);
    expect(r.body.data).toEqual({
      id: shipmentId,
      status: 'SELESAI',
      aidRequest: { id: aidRequestId, status: 'TERPENUHI', qtyFulfilled: 20 },
      donation: { id: donationId, status: 'TERVERIFIKASI', qtyDistributed: 20 },
    });
    const d = await t.db.selectFrom('donations').select(['qty_total', 'qty_distributed', 'status']).where('id', '=', donationId).executeTakeFirstOrThrow();
    expect(d.qty_total - d.qty_distributed).toBe(30);
    const m = await t.db.selectFrom('matches').select('status').where('id', '=', matchId).executeTakeFirstOrThrow();
    expect(m.status).toBe('TUNTAS');
    const cpView = await api.get(`/aid-requests/${aidRequestId}`, cp.token);
    expect(cpView.body.data.displayStep).toEqual({ step: 4, label: 'Selesai', tone: 'success' });
    // Notifikasi (outbox) untuk Donatur dibuat di transaksi yang sama.
    const ev = await t.db.selectFrom('outbox_events').select('type').where('aggregate_id', '=', shipmentId).execute();
    expect(ev.map((e) => e.type)).toEqual(expect.arrayContaining(['MATCH_APPROVED', 'QUOTE_PROPOSED', 'SHIPMENT_DISPATCHED', 'SHIPMENT_RECEIVED', 'SHIPMENT_COMPLETED']));
  });

  it('16b. Admin melihat daftar bukti dan meminta unggah ulang (FR-048)', async () => {
    const v = await api.get(`/shipments/${shipmentId}`, admins.admin1.token);
    const kinds = v.body.data.proofs.map((p: { kind: string }) => p.kind).sort();
    expect(kinds).toEqual(expect.arrayContaining(['BUKTI_KIRIM', 'BUKTI_TERIMA']));
    const terima = v.body.data.proofs.find((p: { kind: string }) => p.kind === 'BUKTI_TERIMA');
    const r = await api.post(`/admin/shipments/${shipmentId}/reupload-request`, admins.admin1.token, { fileId: terima.fileId, reason: 'Foto buram; mohon unggah ulang tanpa wajah.' });
    expect(r.status).toBe(200);
    expect(r.body.data).toEqual({ id: shipmentId, fileId: terima.fileId, requested: true });
    const cpView = await api.get(`/shipments/${shipmentId}`, cp.token);
    expect(cpView.body.data.proofs).toBeUndefined();
    expect(cpView.body.data.proofRequests).toEqual([{ fileId: terima.fileId, kind: 'BUKTI_TERIMA', reason: 'Foto buram; mohon unggah ulang tanpa wajah.', requestedAt: expect.any(String) }]);
    // Donatur tidak melihat permintaan atas bukti terima milik CP.
    expect((await api.get(`/shipments/${shipmentId}`, donor.token)).body.data.proofRequests).toEqual([]);

    // Bukti kirim tidak diminta ulang → tidak boleh diganti.
    const kirim = v.body.data.proofs.find((p: { kind: string }) => p.kind === 'BUKTI_KIRIM');
    const kirimNew = await api.upload(admins.admin1.token, 'BUKTI_KIRIM', 'PENGIRIMAN', shipmentId);
    const notRequested = await api.post(`/shipments/${shipmentId}/proofs/${kirim.fileId}/replacement`, admins.admin1.token, { newFileId: kirimNew });
    expect(notRequested.body.error.code).toBe('TRANSITION_NOT_ALLOWED');
    // Donatur tidak boleh mengganti bukti terima.
    const byDonor = await api.post(`/shipments/${shipmentId}/proofs/${terima.fileId}/replacement`, donor.token, { newFileId: kirimNew });
    expect(byDonor.status).toBe(403);
    expect(byDonor.body.error.code).toBe('PERMISSION_REQUIRED');

    const fresh = await api.upload(cp.token, 'BUKTI_TERIMA', 'PENGIRIMAN', shipmentId);
    const rep = await api.post(`/shipments/${shipmentId}/proofs/${terima.fileId}/replacement`, cp.token, { newFileId: fresh });
    expect(rep.status).toBe(200);
    expect(rep.body.data).toMatchObject({ id: shipmentId, oldFileId: terima.fileId, newFileId: fresh, kind: 'BUKTI_TERIMA' });
    expect((await api.get(`/shipments/${shipmentId}`, cp.token)).body.data.proofRequests).toEqual([]);
    const after = await api.get(`/shipments/${shipmentId}`, admins.admin1.token);
    expect(after.body.data.proofs.find((p: { fileId: string }) => p.fileId === terima.fileId)).toMatchObject({ replacedByFileId: fresh, replacedAt: expect.any(String) });
    expect(after.body.data.proofs.find((p: { fileId: string }) => p.fileId === fresh)).toMatchObject({ kind: 'BUKTI_TERIMA', replacedByFileId: null, reuploadRequestedAt: null });
    const twice = await api.post(`/shipments/${shipmentId}/proofs/${terima.fileId}/replacement`, cp.token, { newFileId: fresh });
    expect(twice.body.error.code).toBe('TRANSITION_NOT_ALLOWED');
    const reqOld = await api.post(`/admin/shipments/${shipmentId}/reupload-request`, admins.admin1.token, { fileId: terima.fileId, reason: 'Coba minta ulang bukti lama.' });
    expect(reqOld.body.error.code).toBe('TRANSITION_NOT_ALLOWED');
    // Bukti kirim Metode 2 diunggah Admin 1: hanya pengunggahnya yang boleh mengganti.
    expect((await api.post(`/admin/shipments/${shipmentId}/reupload-request`, admins.admin2.token, { fileId: kirim.fileId, reason: 'Resi tidak terbaca di foto.' })).status).toBe(200);
    expect((await api.post(`/shipments/${shipmentId}/proofs/${kirim.fileId}/replacement`, admins.admin2.token, { newFileId: kirimNew })).body.error.code).toBe('PERMISSION_REQUIRED');
    expect((await api.post(`/shipments/${shipmentId}/proofs/${kirim.fileId}/replacement`, admins.admin1.token, { newFileId: kirimNew })).status).toBe(200);
  });

  it('17. Riwayat status lengkap & rantai hash audit utuh (FR-017, FR-073)', async () => {
    const tr = await t.db.selectFrom('status_transitions').select(['transition_code']).where('object_id', '=', shipmentId).orderBy('id').execute();
    expect(tr.map((x) => x.transition_code)).toEqual(['T-SHP-01', 'T-SHP-03', 'T-SHP-04', 'T-SHP-06', 'T-SHP-10', 'T-SHP-13', 'T-SHP-14']);
    const v = await t.app.get(AuditService).verifyChain(t.db);
    expect(v.ok).toBe(true);
    expect(v.brokenAtId).toBeNull();
    expect(v.checked).toBeGreaterThan(50);
    // Audit tidak memuat id akun mentah Donatur/CP pada object_ref objek orang (pseudonim).
    const raw = await t.db.selectFrom('audit_log').select('id').where('object_ref', 'in', [donor.accountId, cp.accountId]).execute();
    expect(raw).toHaveLength(0);
  });
});
