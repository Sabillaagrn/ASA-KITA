/**
 * Golden test skor (SKPL v0.2 §8.4 & §8.7 KU-1..KU-8; Task 04 testing TC-MAT-01..08).
 * Nilai dibandingkan sebagai STRING desimal persis (NFR-029), bukan float.
 */
import { assertWeights, computeScore, evaluateFilters, rankCandidates, roundHalfUp, type CandidateFacts, type ScoreParams } from '../../src/modules/matching/scoring';

const PARAMS: ScoreParams = {
  weights: { U: '0.35', K: '0.25', L: '0.20', P: '0.20' },
  urgencyValues: { MENDESAK: 100, MINGGU_INI: 70, REGULER: 40 },
  lFullDays: 30,
  pStep: 25,
};
const T = new Date('2026-12-27T08:00:00.000Z');
const daysBefore = (d: number, extraMs = 0) => new Date(T.getTime() - d * 86_400_000 - extraMs).toISOString();

const baseFacts = (o: Partial<CandidateFacts> = {}): CandidateFacts => ({
  aidRequestId: 'r1', donationId: 'd1',
  donationVerified: true, donationFlagged: false, donorVerified: true,
  requestVerified: true, requestRemaining: 20, organizationVerified: true, requestFlagged: false,
  sameItem: true, donorIsCpOfOrg: false, adminConflict: false,
  distanceKm: '3.2', radiusKm: '25',
  isFood: false, foodHoursLeft: null, foodMinHours: 3,
  donationAvailable: 50, rejectedRecently: false,
  ...o,
});

describe('KU-1: U Mendesak, n=40, r=37, hari=26, n90=1', () => {
  const s = computeScore({ urgency: 'MENDESAK', beneficiaries: 40, vulnerable: 37, firstVerifiedAt: daysBefore(26), n90: 1 }, PARAMS, T);
  it('komponen K=93 (92,5→93), L=87 (86,67→87), P=75, U=100', () => {
    expect([s.u, s.k, s.l, s.p, s.days]).toEqual([100, 93, 87, 75, 26]);
  });
  it('S_eksak 90,6500 → S_simpan 90,7 → S_tampil 91', () => {
    expect(s.sExact).toBe('90.6500');
    expect(s.sStored).toBe('90.7');
    expect(s.sDisplay).toBe(91);
  });
});

describe('Contoh SKPL §8.4', () => {
  it('U=70, K=33, L=7, P=100 → 54,15 → 54,2 → 54', () => {
    // K=33: r/n = 33/100; L=7: hari=2 → 6,67 → 7; P=100: n90=0
    const s = computeScore({ urgency: 'MINGGU_INI', beneficiaries: 100, vulnerable: 33, firstVerifiedAt: daysBefore(2), n90: 0 }, PARAMS, T);
    expect([s.u, s.k, s.l, s.p]).toEqual([70, 33, 7, 100]);
    expect(s.sExact).toBe('54.1500');
    expect(s.sStored).toBe('54.2');
    expect(s.sDisplay).toBe(54);
  });
});

describe('KU-2 / KU-3: pemecah seri', () => {
  it('KU-2: S sama 80,0 → jarak 3,2 km menjadi Rekomendasi', () => {
    const ranked = rankCandidates([
      { aidRequestId: 'a', sStored: '80.0', distanceKm: '5.0', firstVerifiedAt: '2026-12-01T00:00:00Z' },
      { aidRequestId: 'b', sStored: '80.0', distanceKm: '3.2', firstVerifiedAt: '2026-12-01T00:00:00Z' },
    ]);
    expect(ranked[0].aidRequestId).toBe('b');
  });
  it('KU-3: S & jarak sama → terverifikasi 1 Des lebih dahulu dari 3 Des', () => {
    const ranked = rankCandidates([
      { aidRequestId: 'a', sStored: '80.0', distanceKm: '3.2', firstVerifiedAt: '2026-12-03T00:00:00Z' },
      { aidRequestId: 'z', sStored: '80.0', distanceKm: '3.2', firstVerifiedAt: '2026-12-01T00:00:00Z' },
    ]);
    expect(ranked.map((r) => r.aidRequestId)).toEqual(['z', 'a']);
  });
});

describe('KU-4: makanan, jarak 12 km', () => {
  it('tidak lolos E5 dengan alasan "di luar radius 10 km"', () => {
    const r = evaluateFilters(baseFacts({ isFood: true, foodHoursLeft: 6, distanceKm: '12.0', radiusKm: '10' }));
    expect(r.eligible).toBe(false);
    expect(r.failed).toHaveLength(1);
    expect(r.failed[0]).toMatch(/^E5: .*di luar radius 10 km$/);
  });
});

describe('KU-5: hibah 50 unit, pengajuan sisa 20', () => {
  it('alokasi = 20 (sisa 30 setelah SELESAI diuji di e2e alur penuh)', () => {
    const r = evaluateFilters(baseFacts({ donationAvailable: 50, requestRemaining: 20 }));
    expect(r).toEqual({ eligible: true, failed: [], allocation: 20 });
  });
});

describe('KU-6: determinisme', () => {
  it('evaluasi ulang dengan input & t sama menghasilkan objek identik (serialisasi byte-per-byte)', () => {
    const input = { urgency: 'MINGGU_INI' as const, beneficiaries: 37, vulnerable: 11, firstVerifiedAt: daysBefore(13, 3_600_000), n90: 2 };
    const a = computeScore(input, PARAMS, T);
    for (let i = 0; i < 50; i++) expect(JSON.stringify(computeScore(input, PARAMS, new Date(T.getTime())))).toBe(JSON.stringify(a));
  });
});

describe('KU-7 / KU-8: batas komponen', () => {
  it('KU-7: hari = 45 → L = 100', () => {
    expect(computeScore({ urgency: 'REGULER', beneficiaries: 10, vulnerable: 0, firstVerifiedAt: daysBefore(45), n90: 0 }, PARAMS, T).l).toBe(100);
  });
  it('KU-8: n90 = 5 → P = 0 (tidak negatif)', () => {
    expect(computeScore({ urgency: 'REGULER', beneficiaries: 10, vulnerable: 0, firstVerifiedAt: daysBefore(0), n90: 5 }, PARAMS, T).p).toBe(0);
    expect(computeScore({ urgency: 'REGULER', beneficiaries: 10, vulnerable: 0, firstVerifiedAt: daysBefore(0), n90: 9 }, PARAMS, T).p).toBe(0);
  });
});

describe('Aturan pendukung', () => {
  it('hari dihitung floor; waktu verifikasi di masa depan → 0 hari', () => {
    expect(computeScore({ urgency: 'REGULER', beneficiaries: 1, vulnerable: 0, firstVerifiedAt: daysBefore(1, -1), n90: 0 }, PARAMS, T).days).toBe(0);
    expect(computeScore({ urgency: 'REGULER', beneficiaries: 1, vulnerable: 0, firstVerifiedAt: new Date(T.getTime() + 86_400_000).toISOString(), n90: 0 }, PARAMS, T).days).toBe(0);
  });
  it('round half-up desimal (bukan banker\'s rounding, bukan float)', () => {
    expect(roundHalfUp('92.5', 0).toString()).toBe('93');
    expect(roundHalfUp('0.5', 0).toString()).toBe('1');
    expect(roundHalfUp('2.45', 1).toFixed(1)).toBe('2.5');
    expect(roundHalfUp('90.65', 1).toFixed(1)).toBe('90.7');
    expect(roundHalfUp('1.005', 2).toFixed(2)).toBe('1.01'); // float JS akan memberi 1.00
  });
  it('S_tampil dari S_simpan (bukan dari S_eksak): 90,45 → 90,5 → 91', () => {
    const sStored = roundHalfUp('90.45', 1);
    expect(sStored.toFixed(1)).toBe('90.5');
    expect(roundHalfUp(sStored, 0).toNumber()).toBe(91);
    expect(roundHalfUp('90.45', 0).toNumber()).toBe(90); // pembulatan langsung akan berbeda
  });
  it('bobot wajib berjumlah tepat 1,00', () => {
    expect(() => assertWeights({ U: '0.35', K: '0.25', L: '0.20', P: '0.20' })).not.toThrow();
    expect(() => assertWeights({ U: '0.35', K: '0.25', L: '0.20', P: '0.21' })).toThrow(/tepat 1.00/);
    expect(() => computeScore({ urgency: 'REGULER', beneficiaries: 1, vulnerable: 0, firstVerifiedAt: T.toISOString(), n90: 0 }, { ...PARAMS, weights: { U: '0.1', K: '0.1', L: '0.1', P: '0.1' } }, T)).toThrow();
  });
  it('n < 1 ditolak', () => {
    expect(() => computeScore({ urgency: 'REGULER', beneficiaries: 0, vulnerable: 0, firstVerifiedAt: T.toISOString(), n90: 0 }, PARAMS, T)).toThrow(/n harus/);
  });
  it('penjelasan memuat rumus dengan nilai aktual', () => {
    const s = computeScore({ urgency: 'MENDESAK', beneficiaries: 40, vulnerable: 37, firstVerifiedAt: daysBefore(26), n90: 1 }, PARAMS, T);
    expect(s.explanation.at(-1)).toBe('S=0.35·100+0.25·93+0.20·87+0.20·75=90.6500 → 90.7 → 91');
  });
});
