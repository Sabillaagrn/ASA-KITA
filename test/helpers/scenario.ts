/** Skenario bersama untuk e2e: organisasi/Donatur terverifikasi, pengajuan, hibah, pengiriman s.d. DIKIRIM. */
import { COURIER_IDS } from '../../scripts/seed/reference';
import { Admins, Api, PDF_MIN, passAll } from './app';

export interface Cp {
  token: string;
  accountId: string;
  phone: string;
  orgId: string;
  membershipId: string;
}
export interface Donor {
  token: string;
  accountId: string;
  phone: string;
}

const ok = (r: { status: number; body: unknown }, expected: number, what: string) => {
  if (r.status !== expected) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.body)}`);
};

export async function verifiedOrg(api: Api, admins: Admins, name = 'Posko Uji'): Promise<Cp> {
  const reg = await api.register(`CP ${name}`);
  const r = await api.post('/organizations', reg.token, {
    name, categoryCode: 'DAPUR_UMUM_POSKO', addressLine: 'Jl. Cibiru Hilir No. 5, RT 02/RW 05', districtId: 'DEV-CIBIRU',
    lat: -6.93712, lng: 107.71806, description: 'Dapur umum warga.', positionTitle: 'Ketua Posko',
  });
  ok(r, 201, 'org');
  const cp: Cp = { ...reg, orgId: r.body.data.organizationId, membershipId: r.body.data.membershipId };
  await api.upload(cp.token, 'DOK_ORGANISASI', 'ORGANISASI', cp.orgId, PDF_MIN, 'application/pdf');
  await api.upload(cp.token, 'KTP', 'CP', cp.membershipId);
  await api.upload(cp.token, 'SURAT_CP', 'CP', cp.membershipId, PDF_MIN, 'application/pdf');
  ok(await api.post('/organizations/current/submit', cp.token, {}), 200, 'submit');
  const a = admins.admin1.token;
  ok(await api.put(`/admin/subjects/CP/${cp.membershipId}/checklist`, a, passAll(['CK-CP-01', 'CK-CP-02', 'CK-CP-03', 'CK-CP-04'])), 200, 'ck-cp');
  ok(await api.post(`/admin/subjects/CP/${cp.membershipId}/decision`, a, { decision: 'TERVERIFIKASI' }), 200, 'cp');
  ok(await api.put(`/admin/subjects/ORGANISASI/${cp.orgId}/checklist`, a, passAll(['CK-ORG-01', 'CK-ORG-02', 'CK-ORG-03', 'CK-ORG-04'])), 200, 'ck-org');
  ok(await api.post(`/admin/subjects/ORGANISASI/${cp.orgId}/decision`, a, { decision: 'TERVERIFIKASI' }), 200, 'org');
  return cp;
}

export async function verifiedDonor(api: Api, admins: Admins, isAnonymous = true): Promise<Donor> {
  const d = await api.register('Donatur Uji');
  ok(await api.post('/donor-profile', d.token, { isAnonymous }), 201, 'donor-profile');
  const a = admins.admin1.token;
  ok(await api.put(`/admin/subjects/DONATUR/${d.accountId}/checklist`, a, passAll(['CK-DON-01', 'CK-DON-02', 'CK-DON-03', 'CK-DON-04'])), 200, 'ck-don');
  ok(await api.post(`/admin/subjects/DONATUR/${d.accountId}/decision`, a, { decision: 'TERVERIFIKASI' }), 200, 'donor');
  return d;
}

export async function submitRequest(api: Api, cp: Cp, qty = 20, catalogItemId = 'BRG-SELIMUT'): Promise<{ status: number; body: any }> {
  return api.post('/aid-requests', cp.token, { catalogItemId, qtyRequested: qty, beneficiaries: 40, vulnerableCount: 10, urgency: 'MENDESAK', reasonText: 'Warga terdampak banjir membutuhkan bantuan segera.', honestyDeclared: true });
}

export async function verifiedRequest(api: Api, admins: Admins, cp: Cp, qty = 20): Promise<string> {
  const r = await submitRequest(api, cp, qty);
  ok(r, 201, 'aid-request');
  const id = r.body.data.id;
  ok(await api.put(`/admin/subjects/PENGAJUAN/${id}/checklist`, admins.admin1.token, passAll(['CK-REQ-01', 'CK-REQ-02', 'CK-REQ-03', 'CK-REQ-04', 'CK-REQ-05'])), 200, 'ck-req');
  ok(await api.post(`/admin/subjects/PENGAJUAN/${id}/decision`, admins.admin1.token, { decision: 'TERVERIFIKASI' }), 200, 'req');
  return id;
}

export async function submitDonation(api: Api, donor: Donor, qty = 50): Promise<string> {
  const photo = await api.upload(donor.token, 'FOTO_HIBAH', 'DONATUR', donor.accountId);
  const now = Date.now();
  const r = await api.post('/donations', donor.token, {
    catalogItemId: 'BRG-SELIMUT', qtyTotal: qty, condition: 'BARU', description: 'Selimut tebal baru.',
    pickup: { lat: -6.9301, lng: 107.7202, address: 'Jl. Manisi No. 12, Cibiru', districtId: 'DEV-CIBIRU' },
    readyFrom: new Date(now).toISOString(), readyUntil: new Date(now + 5 * 86_400_000).toISOString(), preferredMethod: 'METODE_2', photoFileIds: [photo], eligibilityDeclared: true,
  });
  ok(r, 201, 'donation');
  return r.body.data.id;
}

export async function verifiedDonation(api: Api, admins: Admins, donor: Donor, qty = 50): Promise<string> {
  const id = await submitDonation(api, donor, qty);
  ok(await api.put(`/admin/subjects/HIBAH/${id}/checklist`, admins.admin1.token, passAll(['CK-ITM-01', 'CK-ITM-02', 'CK-ITM-04', 'CK-ITM-05'])), 200, 'ck-itm');
  ok(await api.post(`/admin/subjects/HIBAH/${id}/decision`, admins.admin1.token, { decision: 'TERVERIFIKASI' }), 200, 'itm');
  return id;
}

/** Matching (pasangan tertentu, apa pun peringkatnya) → Metode 2 → ongkir disetujui → kurir dipesan → DIKIRIM. */
export async function dispatchedShipment(api: Api, admins: Admins, cp: Cp, donor: Donor) {
  const aidRequestId = await verifiedRequest(api, admins, cp);
  const donationId = await verifiedDonation(api, admins, donor);
  const a = admins.admin1.token;
  const run = await api.post('/admin/candidate-runs', a, { donationId });
  ok(run, 201, 'candidates');
  const cand = run.body.data.candidates.find((c: { aidRequestId: string }) => c.aidRequestId === aidRequestId);
  if (!cand) throw new Error(`pengajuan ${aidRequestId} tidak ada di kandidat`);
  const food = false;
  const m = await api.post('/admin/matches', a, {
    candidateRunId: run.body.data.candidateRunId, donationId, aidRequestId,
    checklist: passAll(['CK-MAT-01', 'CK-MAT-02', 'CK-MAT-03', 'CK-MAT-04', ...(cand.rank !== 1 ? ['CK-MAT-05'] : []), ...(food ? ['CK-MAT-06'] : [])]).items,
    ...(cand.rank !== 1 ? { selectionReason: 'Dipilih untuk skenario uji otomatis (bukan peringkat 1).' } : {}),
  });
  ok(m, 201, 'match');
  const matchId = m.body.data.matchId;
  const ap = await api.post(`/donor/matches/${matchId}/approve`, donor.token, { deliveryMethod: 'METODE_2' });
  ok(ap, 200, 'approve');
  const shipmentId = ap.body.data.shipment.id;
  const det = await api.put(`/admin/shipments/${shipmentId}/method2-details`, a, { courierServiceId: COURIER_IDS.KURIR_LOKAL_NON_COD, estimatedFee: 25000, paymentMode: 'DIBAYAR_ORG_SAAT_PESAN', pickupSchedule: new Date(Date.now() + 86_400_000).toISOString() });
  ok(det, 200, 'method2');
  ok(await api.post(`/shipments/${shipmentId}/quotes/${det.body.data.quote.id}/approve`, cp.token, { version: det.body.data.quote.version }), 200, 'quote');
  ok(await api.post(`/admin/shipments/${shipmentId}/booking`, a, { bookingRef: 'KRL-UJI', courierName: 'Kurir Uji', courierContact: '+6281299990000', actualFee: 25000 }), 200, 'booking');
  const proof = await api.upload(a, 'BUKTI_KIRIM', 'PENGIRIMAN', shipmentId);
  ok(await api.post(`/shipments/${shipmentId}/dispatch`, a, { proofFileIds: [proof] }), 200, 'dispatch');
  return { aidRequestId, donationId, matchId, shipmentId };
}
