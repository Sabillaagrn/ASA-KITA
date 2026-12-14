/**
 * E2E modul pendukung (Task 04 §2.10–2.12): notifikasi + outbox, audit log, integritas, riwayat perubahan,
 * identitas Donatur, legal hold, banding (+ efek & pengecualian kuota), laporan (kendala → T-SHP-13 / T-SHP-12),
 * dasbor publik, KPI, pencarian ID.
 */
import { MINUTE } from '../../src/infrastructure/clock/clock';
import { NotificationsService } from '../../src/modules/notifications/notifications.service';
import { ReportingService } from '../../src/modules/reporting/reporting.module';
import { Admins, Api, TestApp, createTestApp, passAll, setupAdmins } from '../helpers/app';
import { Cp, Donor, dispatchedShipment, submitRequest, verifiedDonor, verifiedOrg, verifiedRequest } from '../helpers/scenario';

describe('Modul pendukung (e2e)', () => {
  let t: TestApp;
  let api: Api;
  let admins: Admins;
  let cp: Cp;
  let donor: Donor;
  let notifications: NotificationsService;

  beforeAll(async () => {
    t = await createTestApp();
    api = new Api(t);
    admins = await setupAdmins(t, api);
    cp = await verifiedOrg(api, admins, 'Posko Pendukung');
    donor = await verifiedDonor(api, admins, true);
    notifications = t.app.get(NotificationsService);
  });
  afterAll(async () => t?.close());

  describe('Notifikasi + outbox', () => {
    it('dispatch outbox membuat notifikasi in-app + WA (mock), dedup bila diproses ulang', async () => {
      const r1 = await notifications.dispatchOutbox();
      expect(r1.events).toBeGreaterThan(0);
      const before = await t.db.selectFrom('notifications').select('id').execute();
      // Simulasikan pemrosesan ulang (at-least-once): tandai event belum diproses lalu jalankan lagi.
      await t.db.updateTable('outbox_events').set({ processed_at: null }).execute();
      const r2 = await notifications.dispatchOutbox();
      expect(r2.notifications).toBe(0);
      const after = await t.db.selectFrom('notifications').select('id').execute();
      expect(after.length).toBe(before.length);
      expect(t.sender.lastTo(cp.phone, 'NOTIFIKASI')).toBeDefined();
    });

    it('GET /notifications hanya milik sendiri + meta.unreadCount; tandai dibaca; milik orang lain 404', async () => {
      const r = await api.get('/notifications', cp.token);
      expect(r.status).toBe(200);
      expect(r.body.data.length).toBeGreaterThan(0);
      expect(r.body.data[0]).toMatchObject({ title: 'Hasil verifikasi', readAt: null });
      const unread = r.body.meta.unreadCount;
      expect(unread).toBe(r.body.data.length);
      const id = r.body.data[0].id;
      const read = await api.post(`/notifications/${id}/read`, cp.token, {});
      expect(read.status).toBe(200);
      expect(read.body.data.readAt).not.toBeNull();
      expect((await api.get('/notifications', cp.token)).body.meta.unreadCount).toBe(unread - 1);
      expect((await api.get('/notifications?unreadOnly=true', cp.token)).body.data.every((n: { readAt: string | null }) => n.readAt === null)).toBe(true);
      const other = await api.post(`/notifications/${id}/read`, donor.token, {});
      expect(other.status).toBe(404);
    });
  });

  describe('Audit & privasi Admin', () => {
    it('GET /admin/audit-log: pseudonim; resolveActors perlu LIHAT_RIWAYAT_PERUBAHAN dan dicatat; non-Admin 403', async () => {
      const r = await api.get('/admin/audit-log?actionCode=ORG_VERIFIED', admins.admin2.token);
      expect(r.status).toBe(200);
      expect(r.body.data[0]).toMatchObject({ actionCode: 'ORG_VERIFIED', actor: { role: 'ADMIN', pseudonym: expect.any(String) } });
      expect(r.body.data[0].actor).not.toHaveProperty('name');
      expect(JSON.stringify(r.body)).not.toContain(admins.admin1.id);
      const denied = await api.get('/admin/audit-log?resolveActors=true', admins.admin2.token);
      expect(denied.status).toBe(403);
      expect(denied.body.error.code).toBe('PERMISSION_REQUIRED');
      const resolved = await api.get('/admin/audit-log?actionCode=ORG_VERIFIED&resolveActors=true', admins.admin1.token);
      expect(resolved.body.data[0].actor.name).toEqual(expect.any(String));
      expect(await t.db.selectFrom('audit_log').select('id').where('action_code', '=', 'AUDIT_ACTORS_RESOLVED').execute()).toHaveLength(1);
      expect((await api.get('/admin/audit-log', cp.token)).status).toBe(403);
      // Paginasi cursor (id audit)
      const p1 = await api.get('/admin/audit-log?limit=2', admins.admin2.token);
      expect(p1.body.data).toHaveLength(2);
      const p2 = await api.get(`/admin/audit-log?limit=2&cursor=${p1.body.meta.pagination.nextCursor}`, admins.admin2.token);
      expect(Number(p2.body.data[0].id)).toBeLessThan(Number(p1.body.data[1].id));
    });

    it('POST /admin/audit-integrity-checks → rantai utuh', async () => {
      const r = await api.post('/admin/audit-integrity-checks', admins.admin2.token, {});
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({ ok: true, brokenAtId: null });
      expect(r.body.data.checked).toBeGreaterThan(10);
    });

    it('GET /admin/change-history/{id}: perlu LIHAT_RIWAYAT_PERUBAHAN, akses dicatat', async () => {
      // Penolakan dengan alasan menghasilkan change_history.
      const reqId = (await submitRequest(api, cp)).body.data.id;
      const dec = await api.post(`/admin/subjects/PENGAJUAN/${reqId}/decision`, admins.admin1.token, { decision: 'PERLU_REVISI', reasonCode: 'DATA_KURANG', reasonText: 'Mohon lengkapi jumlah penerima manfaat.' });
      expect(dec.status).toBe(200);
      const ch = await t.db.selectFrom('change_history').select('id').where('object_id', '=', reqId).orderBy('at', 'desc').executeTakeFirstOrThrow();
      const denied = await api.get(`/admin/change-history/${ch.id}`, admins.admin2.token);
      expect(denied.status).toBe(403);
      expect(denied.body.error.code).toBe('PERMISSION_REQUIRED');
      const r = await api.get(`/admin/change-history/${ch.id}`, admins.admin1.token);
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({ objectType: 'AID_REQUEST', objectId: reqId, freeText: { reason: 'Mohon lengkapi jumlah penerima manfaat.' }, redacted: false });
      const logged = await t.db.selectFrom('audit_log').select('object_ref').where('action_code', '=', 'CHANGE_HISTORY_VIEWED').execute();
      expect(logged.map((l) => l.object_ref)).toContain(ch.id);
      // Batalkan pengajuan revisi agar kuota organisasi tidak terpakai untuk test lain.
      expect((await api.post(`/aid-requests/${reqId}/cancel`, cp.token, { reasonCode: 'TIDAK_JADI' })).status).toBe(200);
    });

    it('GET /admin/donors/{id}/identity: izin + tujuan + step-up segar; akses dicatat dengan pseudonim', async () => {
      const q = `purposeCode=INVESTIGASI_LAPORAN&purposeText=${encodeURIComponent('Investigasi laporan penyalahgunaan nomor 12.')}`;
      const denied = await api.get(`/admin/donors/${donor.accountId}/identity?${q}`, admins.admin2.token);
      expect(denied.status).toBe(403);
      expect(denied.body.error.code).toBe('PERMISSION_REQUIRED');
      expect((await api.get(`/admin/donors/${donor.accountId}/identity?purposeCode=INVESTIGASI_LAPORAN`, admins.admin1.token)).status).toBe(400);
      const r = await api.get(`/admin/donors/${donor.accountId}/identity?${q}`, admins.admin1.token);
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({ accountId: donor.accountId, name: 'Donatur Uji', phone: donor.phone, isAnonymous: true });
      const a = await t.db.selectFrom('audit_log').select(['object_ref', 'reason_code', 'change_ref']).where('action_code', '=', 'DONOR_IDENTITY_ACCESSED').executeTakeFirstOrThrow();
      expect(a.object_ref).not.toBe(donor.accountId);
      expect(a.reason_code).toBe('INVESTIGASI_LAPORAN');
      // Step-up kedaluwarsa setelah 15 menit → STEP_UP_REQUIRED (sesi Admin 30 menit idle masih hidup).
      t.clock.setFixed(new Date(Date.now() + 16 * MINUTE));
      try {
        const stale = await api.get(`/admin/donors/${donor.accountId}/identity?${q}`, admins.admin1.token);
        expect(stale.status).toBe(403);
        expect(stale.body.error.code).toBe('STEP_UP_REQUIRED');
      } finally {
        t.clock.setFixed(null);
      }
    });
  });

  describe('Legal hold', () => {
    it('perlu LEGAL_HOLD; reviewBy ≤ 90 hari; tempatkan, daftar, cabut; cabut ulang 409', async () => {
      const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
      const body = { subjectType: 'ORGANISASI', subjectId: cp.orgId, reasonCode: 'PERMINTAAN_APARAT', reasonText: 'Surat permintaan penyidik terkait dugaan penyalahgunaan.', reviewBy: day(30) };
      expect((await api.post('/admin/legal-holds', admins.admin2.token, body)).status).toBe(403);
      const tooLong = await api.post('/admin/legal-holds', admins.admin1.token, { ...body, reviewBy: day(91) });
      expect(tooLong.status).toBe(400);
      expect((await api.post('/admin/legal-holds', admins.admin1.token, { ...body, subjectId: '00000000-0000-4000-8000-000000000000' })).status).toBe(404);
      const r = await api.post('/admin/legal-holds', admins.admin1.token, body);
      expect(r.status).toBe(201);
      expect(r.body.data).toMatchObject({ subjectType: 'ORGANISASI', subjectId: cp.orgId, status: 'AKTIF', reviewBy: day(30), reviewOverdue: false });
      const list = await api.get('/admin/legal-holds?status=AKTIF', admins.admin1.token);
      expect(list.body.data.map((h: { id: string }) => h.id)).toContain(r.body.data.id);
      // Batas 90 hari juga dijaga constraint DB.
      await expect(t.db.updateTable('legal_holds').set({ review_by: day(120) }).where('id', '=', r.body.data.id).execute()).rejects.toThrow(/legal_holds_review_window/);
      const rel = await api.post(`/admin/legal-holds/${r.body.data.id}/release`, admins.admin1.token, { reason: 'Perkara selesai, penahanan dicabut.' });
      expect(rel.status).toBe(200);
      expect(rel.body.data.status).toBe('DICABUT');
      const again = await api.post(`/admin/legal-holds/${r.body.data.id}/release`, admins.admin1.token, { reason: 'Perkara selesai, penahanan dicabut.' });
      expect(again.status).toBe(409);
    });
  });

  describe('Banding', () => {
    let cp2: Cp;
    let rejectedReqId: string;
    let decisionId: string;
    let appealId: string;

    beforeAll(async () => {
      cp2 = await verifiedOrg(api, admins, 'Posko Banding');
      rejectedReqId = (await submitRequest(api, cp2)).body.data.id;
      await api.put(`/admin/subjects/PENGAJUAN/${rejectedReqId}/checklist`, admins.admin1.token, passAll(['CK-REQ-01', 'CK-REQ-02', 'CK-REQ-03', 'CK-REQ-04', 'CK-REQ-05']));
      const d = await api.post(`/admin/subjects/PENGAJUAN/${rejectedReqId}/decision`, admins.admin1.token, { decision: 'DITOLAK', reasonCode: 'TIDAK_SESUAI', reasonText: 'Kebutuhan tidak sesuai profil organisasi.' });
      expect(d.status).toBe(200);
      decisionId = d.body.data.decisionId;
    });

    it('pihak tak berhak 404; pengajuan banding 201; kedua kali 409 APPEAL_EXISTS', async () => {
      const body = { type: 'PENOLAKAN_PENGAJUAN', decisionId, body: 'Kebutuhan selimut sudah kami konfirmasi ulang ke warga terdampak.' };
      expect((await api.post('/appeals', cp.token, body)).status).toBe(404);
      expect((await api.post('/appeals', cp2.token, { ...body, decisionId: undefined })).status).toBe(400);
      const r = await api.post('/appeals', cp2.token, body);
      expect(r.status).toBe(201);
      expect(r.body.data).toMatchObject({ status: 'DIAJUKAN', subjectType: 'PENGAJUAN', subjectId: rejectedReqId, awaitingReviewer: false });
      appealId = r.body.data.id;
      const dup = await api.post('/appeals', cp2.token, body);
      expect(dup.status).toBe(409);
      expect(dup.body.error.code).toBe('APPEAL_EXISTS');
      expect((await api.get('/appeals', cp2.token)).body.data.map((a: { id: string }) => a.id)).toContain(appealId);
    });

    it('pemutus awal tidak boleh klaim (BR-16); Admin lain klaim; hanya peninjau yang memutus', async () => {
      const own = await api.post(`/admin/appeals/${appealId}/claim`, admins.admin1.token, {});
      expect(own.status).toBe(403);
      expect(own.body.error.code).toBe('CONFLICT_OF_INTEREST');
      const c = await api.post(`/admin/appeals/${appealId}/claim`, admins.admin2.token, {});
      expect(c.status).toBe(200);
      expect(c.body.data.status).toBe('DITINJAU');
      const notReviewer = await api.post(`/admin/appeals/${appealId}/decision`, admins.admin1.token, { decision: 'DITERIMA', reason: 'Bukti tambahan valid.' });
      expect(notReviewer.status).toBe(403);
    });

    it('DITERIMA → T-REQ-09: pengajuan DITOLAK → DIAJUKAN dalam transaksi yang sama', async () => {
      const r = await api.post(`/admin/appeals/${appealId}/decision`, admins.admin2.token, { decision: 'DITERIMA', reason: 'Konfirmasi lapangan menunjukkan kebutuhan nyata.' });
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({ status: 'DITERIMA', effect: { transition: 'T-REQ-09', subjectStatus: 'DIAJUKAN' } });
      const req = await t.db.selectFrom('aid_requests').select('status').where('id', '=', rejectedReqId).executeTakeFirstOrThrow();
      expect(req.status).toBe('DIAJUKAN');
      const tr = await t.db.selectFrom('status_transitions').select(['transition_code', 'actor_kind']).where('object_id', '=', rejectedReqId).orderBy('id', 'desc').executeTakeFirstOrThrow();
      expect(tr).toEqual({ transition_code: 'T-REQ-09', actor_kind: 'SISTEM' });
      const again = await api.post(`/admin/appeals/${appealId}/decision`, admins.admin2.token, { decision: 'DITOLAK', reason: 'Percobaan memutus ulang.' });
      expect(again.status).toBe(409);
      expect(again.body.error.code).toBe('ALREADY_DECIDED');
    });

    it('lewat 30 hari sejak keputusan → 410 DEADLINE_PASSED', async () => {
      const id = (await submitRequest(api, cp2)).body.data.id;
      const d = await api.post(`/admin/subjects/PENGAJUAN/${id}/decision`, admins.admin1.token, { decision: 'DITOLAK', reasonCode: 'DUPLIKAT', reasonText: 'Pengajuan ganda untuk kebutuhan yang sama.' });
      await t.db.updateTable('verification_decisions').set({ appeal_window_ends_at: new Date(Date.now() - 60_000) }).where('id', '=', d.body.data.decisionId).execute();
      const r = await api.post('/appeals', cp2.token, { type: 'PENOLAKAN_PENGAJUAN', decisionId: d.body.data.decisionId, body: 'Mohon ditinjau ulang pengajuan kami yang ditolak.' });
      expect(r.status).toBe(410);
      expect(r.body.error.code).toBe('DEADLINE_PASSED');
    });

    it('KEBUTUHAN_MENDESAK diterima → satu pengajuan tambahan walau kuota penuh (FR-014)', async () => {
      // cp2: satu aktif (hasil banding, DIAJUKAN) + tambah satu → kuota 2 penuh.
      expect((await submitRequest(api, cp2)).status).toBe(201);
      const full = await submitRequest(api, cp2);
      expect(full.status).toBe(409);
      expect(full.body.error.code).toBe('QUOTA_EXCEEDED');
      const ap = await api.post('/appeals', cp2.token, { type: 'KEBUTUHAN_MENDESAK', body: 'Banjir susulan; 30 keluarga baru mengungsi ke posko malam ini.' });
      expect(ap.status).toBe(201);
      expect(ap.body.data.subjectType).toBe('ORGANISASI');
      expect((await api.post('/appeals', cp2.token, { type: 'KEBUTUHAN_MENDESAK', body: 'Banjir susulan; 30 keluarga baru mengungsi ke posko malam ini.' })).status).toBe(409);
      expect((await api.post(`/admin/appeals/${ap.body.data.id}/claim`, admins.admin1.token, {})).status).toBe(200);
      const dec = await api.post(`/admin/appeals/${ap.body.data.id}/decision`, admins.admin1.token, { decision: 'DITERIMA', reason: 'Kondisi darurat terkonfirmasi.' });
      expect(dec.body.data.effect).toEqual({ quotaException: true });
      const extra = await submitRequest(api, cp2);
      expect(extra.status).toBe(201);
      expect(extra.body.data.quota.exceptionAppealId).toBe(ap.body.data.id);
      const used = await t.db.selectFrom('appeals').select('quota_exception_used').where('id', '=', ap.body.data.id).executeTakeFirstOrThrow();
      expect(used.quota_exception_used).toBe(true);
      expect((await submitRequest(api, cp2)).status).toBe(409);
    });
  });

  describe('Laporan', () => {
    it('PENYALAHGUNAAN oleh akun mana pun → Admin tindak lanjut → SELESAI; ulang 409', async () => {
      const r = await api.post('/reports', donor.token, { type: 'PENYALAHGUNAAN', subjectType: 'ORGANISASI', subjectId: cp.orgId, body: 'Ada dugaan bantuan dijual kembali oleh pengurus posko.' });
      expect(r.status).toBe(201);
      expect(r.body.data).toMatchObject({ status: 'TERBUKA', holdsReceiptReminder: false });
      expect((await api.get('/admin/reports', admins.admin2.token)).body.data.map((x: { id: string }) => x.id)).toContain(r.body.data.id);
      const withOutcome = await api.post(`/admin/reports/${r.body.data.id}/resolve`, admins.admin2.token, { resolutionCode: 'DITANDAI', outcome: 'GAGAL' });
      expect(withOutcome.status).toBe(400);
      const res = await api.post(`/admin/reports/${r.body.data.id}/resolve`, admins.admin2.token, { resolutionCode: 'DITANDAI', note: 'Organisasi ditandai untuk kunjungan lapangan.' });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ status: 'SELESAI', resolutionCode: 'DITANDAI', shipment: null });
      expect((await api.post(`/admin/reports/${r.body.data.id}/resolve`, admins.admin2.token, { resolutionCode: 'ULANG' })).status).toBe(409);
    });

    it('KENDALA: hanya CP penerima saat DIKIRIM; satu terbuka; diselesaikan DITERIMA dengan bukti CP (T-SHP-13)', async () => {
      const s = await dispatchedShipment(api, admins, cp, donor);
      const body = { type: 'KENDALA', subjectType: 'PENGIRIMAN', subjectId: s.shipmentId, body: 'Paket sudah 3 hari berstatus dikirim tetapi belum sampai.' };
      expect((await api.post('/reports', donor.token, body)).status).toBe(404);
      const r = await api.post('/reports', cp.token, body);
      expect(r.status).toBe(201);
      expect(r.body.data.holdsReceiptReminder).toBe(true);
      expect((await api.post('/reports', cp.token, body)).status).toBe(409);
      const noEvidence = await api.post(`/admin/reports/${r.body.data.id}/resolve`, admins.admin1.token, { resolutionCode: 'DITERIMA_DENGAN_BUKTI', outcome: 'DITERIMA', qtyReceived: 18 });
      expect(noEvidence.status).toBe(422);
      expect(noEvidence.body.error.code).toBe('EVIDENCE_REQUIRED');
      // Bukti Admin sendiri ditolak (harus dari CP penerima).
      const adminFile = await api.upload(admins.admin1.token, 'BUKTI_KIRIM', 'PENGIRIMAN', s.shipmentId);
      expect((await api.post(`/admin/reports/${r.body.data.id}/resolve`, admins.admin1.token, { resolutionCode: 'X_BUKTI', outcome: 'DITERIMA', qtyReceived: 18, proofFileIds: [adminFile] })).status).toBe(400);
      const proof = await api.upload(cp.token, 'BUKTI_TERIMA', 'PENGIRIMAN', s.shipmentId);
      const res = await api.post(`/admin/reports/${r.body.data.id}/resolve`, admins.admin1.token, { resolutionCode: 'DITERIMA_DENGAN_BUKTI', outcome: 'DITERIMA', qtyReceived: 18, proofFileIds: [proof] });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ status: 'SELESAI', shipment: { id: s.shipmentId, status: 'DITERIMA', qtyReceived: 18 } });
      const rc = await t.db.selectFrom('receipt_confirmations').select(['confirmed_by_membership_id', 'qty_ok']).where('shipment_id', '=', s.shipmentId).executeTakeFirstOrThrow();
      expect(rc).toEqual({ confirmed_by_membership_id: cp.membershipId, qty_ok: false });
      // Selesaikan pengiriman agar dasbor publik punya data.
      expect((await api.post(`/admin/shipments/${s.shipmentId}/complete`, admins.admin2.token, { ckShp05: 'LOLOS' })).status).toBe(200);
    });

    it('KENDALA diselesaikan GAGAL → T-SHP-12: matching dibatalkan, pengajuan & hibah dilepas', async () => {
      const cp3 = await verifiedOrg(api, admins, 'Posko Kendala');
      const s = await dispatchedShipment(api, admins, cp3, donor);
      const r = await api.post('/reports', cp3.token, { type: 'KENDALA', subjectType: 'PENGIRIMAN', subjectId: s.shipmentId, body: 'Kurir mengabarkan paket rusak total di perjalanan.' });
      const res = await api.post(`/admin/reports/${r.body.data.id}/resolve`, admins.admin2.token, { resolutionCode: 'RUSAK_DI_JALAN', outcome: 'GAGAL', itemStillAvailable: false });
      expect(res.status).toBe(200);
      expect(res.body.data.shipment).toMatchObject({ status: 'GAGAL', donationStatus: 'TIDAK_TERSEDIA', aidRequestStatus: 'TERVERIFIKASI' });
      const m = await t.db.selectFrom('matches').select('status').where('id', '=', s.matchId).executeTakeFirstOrThrow();
      expect(m.status).toBe('DIBATALKAN');
    });
  });

  describe('Dasbor publik, KPI, pencarian', () => {
    it('sel < 5 disembunyikan sebagai "<5" (unit) ', () => {
      expect(ReportingService.cell(4, 5)).toBe('<5');
      expect(ReportingService.cell(0, 5)).toBe('<5');
      expect(ReportingService.cell(5, 5)).toBe(5);
    });

    it('GET /public/metrics publik, cache 1 jam, sel kecil "<5", tanpa nama organisasi', async () => {
      const r = await api.call('get', '/public/metrics', null);
      expect(r.status).toBe(200);
      expect(r.headers['cache-control']).toBe('public, max-age=3600');
      expect(r.body.data).toMatchObject({ minCell: 5, completedShipments: '<5', month: { completed: '<5', onTargetRatio: '<5', medianHoursToMatch: '<5' } });
      expect(r.body.data.byDistrict).toEqual([{ districtId: 'DEV-CIBIRU', districtName: 'Cibiru (DUMMY)', completed: '<5' }]);
      expect(JSON.stringify(r.body)).not.toContain('Posko Pendukung');
      expect((await api.call('get', '/public/metrics?month=2026-13', null)).status).toBe(400);
    });

    it('GET /admin/kpis menghitung antrean & SLA', async () => {
      const r = await api.get('/admin/kpis', admins.admin2.token);
      expect(r.status).toBe(200);
      expect(r.body.data.queues.PENGAJUAN.waiting).toBeGreaterThanOrEqual(1);
      expect(r.body.data.queues).toHaveProperty('BANDING');
      expect(r.body.data.slaHours).toEqual({ verification: 24, appeal: 24 });
      expect(r.body.data.medianVerificationHours30d.sample).toBeGreaterThan(0);
      expect((await api.get('/admin/kpis', cp.token)).status).toBe(403);
    });

    it('GET /admin/search?id= hanya ID tepat', async () => {
      const id = await verifiedRequest(api, admins, await verifiedOrg(api, admins, 'Posko Cari'));
      const r = await api.get(`/admin/search?id=${id}`, admins.admin2.token);
      expect(r.body.data).toEqual({ type: 'PENGAJUAN', id, status: 'TERVERIFIKASI' });
      expect((await api.get('/admin/search?id=00000000-0000-4000-8000-000000000000', admins.admin2.token)).status).toBe(404);
      expect((await api.get('/admin/search?id=Posko', admins.admin2.token)).status).toBe(400);
    });
  });
});
