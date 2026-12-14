/** Haversine (SKPL §8.5), filter E1–E8 (FR-121), urutan kandidat total (SKPL §8.5). */
import { evaluateFilters, haversineKm, rankCandidates, type CandidateFacts } from '../../src/modules/matching/scoring';

describe('haversineKm', () => {
  it('titik sama → 0.0', () => {
    expect(haversineKm('-6.920000', '107.720000', '-6.920000', '107.720000')).toBe('0.0');
  });
  it('1° bujur di ekuator = 2πR/360 = 111,19 → 111.2 km (R = 6.371,0)', () => {
    expect(haversineKm('0', '0', '0', '1')).toBe('111.2');
    expect(haversineKm('0', '0', '1', '0')).toBe('111.2');
  });
  it('simetris dan hasil string 1 desimal', () => {
    const a = haversineKm('-6.937120', '107.718060', '-6.930100', '107.720200');
    expect(a).toMatch(/^\d+\.\d$/);
    expect(haversineKm('-6.930100', '107.720200', '-6.937120', '107.718060')).toBe(a);
  });
  it('sesuai implementasi referensi floating point (selisih ≤ 0,05 km sebelum pembulatan)', () => {
    const ref = (lat1: number, lng1: number, lat2: number, lng2: number) => {
      const r = (x: number) => (x * Math.PI) / 180;
      const h = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
      return 2 * 6371 * Math.asin(Math.sqrt(h));
    };
    const pairs: [number, number, number, number][] = [
      [-6.92, 107.72, -6.886, 107.613], // Cibiru → Coblong
      [-6.9175, 107.6191, -6.2088, 106.8456], // Bandung → Jakarta
      [-7.1, 107.45, -6.75, 107.85],
    ];
    for (const [a, b, c, d] of pairs) {
      expect(Math.abs(Number(haversineKm(a, b, c, d)) - ref(a, b, c, d))).toBeLessThanOrEqual(0.05 + 1e-9);
    }
  });
});

const ok = (o: Partial<CandidateFacts> = {}): CandidateFacts => ({
  aidRequestId: 'r', donationId: 'd',
  donationVerified: true, donationFlagged: false, donorVerified: true,
  requestVerified: true, requestRemaining: 10, organizationVerified: true, requestFlagged: false,
  sameItem: true, donorIsCpOfOrg: false, adminConflict: false,
  distanceKm: '1.0', radiusKm: '25', isFood: false, foodHoursLeft: null, foodMinHours: 3,
  donationAvailable: 10, rejectedRecently: false, ...o,
});

describe('evaluateFilters E1–E8', () => {
  it('semua lolos → eligible', () => expect(evaluateFilters(ok())).toEqual({ eligible: true, failed: [], allocation: 10 }));

  const cases: [string, Partial<CandidateFacts>, RegExp][] = [
    ['E1 hibah belum terverifikasi', { donationVerified: false }, /^E1:/],
    ['E1 hibah bertanda', { donationFlagged: true }, /^E1:/],
    ['E1 Donatur belum/tidak terverifikasi', { donorVerified: false }, /^E1:/],
    ['E2 pengajuan belum terverifikasi', { requestVerified: false }, /^E2:/],
    ['E2 organisasi tidak terverifikasi', { organizationVerified: false }, /^E2:/],
    ['E2 pengajuan bertanda', { requestFlagged: true }, /^E2:/],
    ['E3 item berbeda', { sameItem: false }, /^E3:/],
    ['E4 Donatur adalah CP organisasi (BR-17)', { donorIsCpOfOrg: true }, /^E4: Donatur/],
    ['E4 konflik Admin (BR-29)', { adminConflict: true }, /^E4: konflik/],
    ['E5 barang di luar 25 km', { distanceKm: '25.1' }, /^E5: jarak 25,1 km di luar radius 25 km$/],
    ['E6 makanan sisa layak < 3 jam', { isFood: true, foodHoursLeft: 2.99, radiusKm: '10' }, /^E6:/],
    ['E6 makanan tanpa batas layak', { isFood: true, foodHoursLeft: null, radiusKm: '10' }, /^E6:/],
    ['E7 hibah habis', { donationAvailable: 0 }, /^E7:/],
    ['E8 ditolak Donatur ≤ 30 hari', { rejectedRecently: true }, /^E8:/],
  ];
  it.each(cases)('%s', (_name, facts, re) => {
    const r = evaluateFilters(ok(facts));
    expect(r.eligible).toBe(false);
    expect(r.failed.some((f) => re.test(f))).toBe(true);
  });

  it('E5 batas tepat radius (25,0 km) masih lolos', () => expect(evaluateFilters(ok({ distanceKm: '25.0' })).eligible).toBe(true));
  it('E6 batas tepat 3 jam masih lolos', () => expect(evaluateFilters(ok({ isFood: true, foodHoursLeft: 3, radiusKm: '10' })).eligible).toBe(true));
  it('E2 sisa kebutuhan 0 juga memicu E7 (alokasi < 1)', () => {
    const r = evaluateFilters(ok({ requestRemaining: 0 }));
    expect(r.failed.map((f) => f.slice(0, 2))).toEqual(['E2', 'E7']);
    expect(r.allocation).toBe(0);
  });
  it('semua alasan gagal disimpan (tidak berhenti di filter pertama)', () => {
    const r = evaluateFilters(ok({ donationVerified: false, sameItem: false, rejectedRecently: true }));
    expect(r.failed.map((f) => f.slice(0, 2))).toEqual(['E1', 'E3', 'E8']);
  });
});

describe('rankCandidates', () => {
  it('S_simpan dibandingkan desimal (bukan string): "100.0" > "80.0" > "9.5"', () => {
    const r = rankCandidates([
      { aidRequestId: 'a', sStored: '9.5', distanceKm: '1.0', firstVerifiedAt: '2026-12-01T00:00:00Z' },
      { aidRequestId: 'b', sStored: '100.0', distanceKm: '9.0', firstVerifiedAt: '2026-12-01T00:00:00Z' },
      { aidRequestId: 'c', sStored: '80.0', distanceKm: '1.0', firstVerifiedAt: '2026-12-01T00:00:00Z' },
    ]);
    expect(r.map((x) => x.aidRequestId)).toEqual(['b', 'c', 'a']);
  });
  it('jarak dibandingkan desimal: "10.0" lebih jauh dari "9.9"', () => {
    const r = rankCandidates([
      { aidRequestId: 'a', sStored: '50.0', distanceKm: '10.0', firstVerifiedAt: '2026-12-01T00:00:00Z' },
      { aidRequestId: 'b', sStored: '50.0', distanceKm: '9.9', firstVerifiedAt: '2026-12-01T00:00:00Z' },
    ]);
    expect(r[0].aidRequestId).toBe('b');
  });
  it('seri penuh → ID menaik (urutan total), tidak bergantung urutan input', () => {
    const xs = ['0193-c', '0193-a', '0193-b'].map((id) => ({ aidRequestId: id, sStored: '70.0', distanceKm: '2.0', firstVerifiedAt: '2026-12-01T00:00:00Z' }));
    expect(rankCandidates(xs).map((x) => x.aidRequestId)).toEqual(['0193-a', '0193-b', '0193-c']);
    expect(rankCandidates([...xs].reverse()).map((x) => x.aidRequestId)).toEqual(['0193-a', '0193-b', '0193-c']);
  });
  it('tidak memutasi array input', () => {
    const xs = [
      { aidRequestId: 'b', sStored: '1.0', distanceKm: '1.0', firstVerifiedAt: '2026-12-01T00:00:00Z' },
      { aidRequestId: 'a', sStored: '2.0', distanceKm: '1.0', firstVerifiedAt: '2026-12-01T00:00:00Z' },
    ];
    rankCandidates(xs);
    expect(xs[0].aidRequestId).toBe('b');
  });
});
