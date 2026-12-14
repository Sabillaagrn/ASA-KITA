import Decimal from 'decimal.js';

/**
 * Perhitungan skor & filter matching — FUNGSI MURNI tanpa efek samping (SKPL §8, Task 04 matching §1–2).
 * Semua aritmetika memakai decimal.js dengan pembulatan HALF-UP; tidak ada floating point pada skor (NFR-029, BR-25).
 */
export const ALGORITHM_VERSION = 'score-v1';

const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
export type Dec = InstanceType<typeof D>;
export const dec = (v: Decimal.Value): Dec => new D(v);
export const roundHalfUp = (v: Decimal.Value, dp: number): Dec => new D(v).toDecimalPlaces(dp, Decimal.ROUND_HALF_UP);

export interface ScoreParams {
  weights: { U: string; K: string; L: string; P: string };
  urgencyValues: { MENDESAK: number; MINGGU_INI: number; REGULER: number };
  lFullDays: number;
  pStep: number;
}

export interface ScoreInput {
  urgency: 'MENDESAK' | 'MINGGU_INI' | 'REGULER';
  /** n: jumlah penerima manfaat (≥ 1) */
  beneficiaries: number;
  /** r: jumlah rentan terverifikasi */
  vulnerable: number;
  firstVerifiedAt: string; // ISO
  n90: number;
}

export interface ScoreResult {
  u: number;
  k: number;
  l: number;
  p: number;
  days: number;
  sExact: string; // 4 desimal
  sStored: string; // 1 desimal
  sDisplay: number;
  explanation: string[];
}

export function assertWeights(w: ScoreParams['weights']): void {
  const sum = dec(w.U).plus(w.K).plus(w.L).plus(w.P);
  if (!sum.eq(1)) throw new Error(`Jumlah bobot harus tepat 1.00 (sekarang ${sum.toString()})`);
}

const clamp = (x: Dec, lo: number, hi: number): Dec => D.max(lo, D.min(hi, x));

/** S = wU·U + wK·K + wL·L + wP·P. S_simpan = round(S,1); S_tampil = round(S_simpan,0). */
export function computeScore(input: ScoreInput, params: ScoreParams, evaluatedAt: Date): ScoreResult {
  assertWeights(params.weights);
  if (input.beneficiaries < 1) throw new Error('n harus ≥ 1');
  const u = params.urgencyValues[input.urgency];
  const k = clamp(roundHalfUp(dec(100).mul(input.vulnerable).div(input.beneficiaries), 0), 0, 100).toNumber();
  const msPerDay = 86_400_000;
  const elapsed = evaluatedAt.getTime() - new Date(input.firstVerifiedAt).getTime();
  const days = Math.max(0, Math.floor(elapsed / msPerDay));
  const l = D.min(100, roundHalfUp(dec(days).mul(100).div(params.lFullDays), 0)).toNumber();
  const p = Math.max(0, 100 - params.pStep * input.n90);
  const w = params.weights;
  const sExact = dec(w.U).mul(u).plus(dec(w.K).mul(k)).plus(dec(w.L).mul(l)).plus(dec(w.P).mul(p));
  const sStored = roundHalfUp(sExact, 1);
  const sDisplay = roundHalfUp(sStored, 0).toNumber();
  return {
    u,
    k,
    l,
    p,
    days,
    sExact: sExact.toFixed(4),
    sStored: sStored.toFixed(1),
    sDisplay,
    explanation: [
      `U=${u} (${input.urgency})`,
      `K=round_half_up(100×${input.vulnerable}/${input.beneficiaries})=${k}`,
      `L=min(100, round_half_up(${days}×100/${params.lFullDays}))=${l}`,
      `P=max(0, 100−${params.pStep}×${input.n90})=${p}`,
      `S=${w.U}·${u}+${w.K}·${k}+${w.L}·${l}+${w.P}·${p}=${sExact.toFixed(4)} → ${sStored.toFixed(1)} → ${sDisplay}`,
    ],
  };
}

/** Jarak haversine (R = 6.371,0 km), dibulatkan half-up 0,1 km (SKPL §8.5). */
export function haversineKm(lat1: Decimal.Value, lng1: Decimal.Value, lat2: Decimal.Value, lng2: Decimal.Value): string {
  const toRad = (x: Decimal.Value) => dec(x).mul(D.acos(-1)).div(180);
  const dLat = toRad(dec(lat2).minus(lat1));
  const dLng = toRad(dec(lng2).minus(lng1));
  const a = D.sin(dLat.div(2)).pow(2).plus(D.cos(toRad(lat1)).mul(D.cos(toRad(lat2))).mul(D.sin(dLng.div(2)).pow(2)));
  const c = dec(2).mul(D.atan2(a.sqrt(), dec(1).minus(a).sqrt()));
  return roundHalfUp(dec('6371.0').mul(c), 1).toFixed(1);
}

export interface CandidateFacts {
  aidRequestId: string;
  donationId: string;
  // E1
  donationVerified: boolean;
  donationFlagged: boolean;
  donorVerified: boolean;
  // E2
  requestVerified: boolean;
  requestRemaining: number;
  organizationVerified: boolean;
  requestFlagged: boolean;
  // E3
  sameItem: boolean;
  // E4
  donorIsCpOfOrg: boolean;
  adminConflict: boolean;
  // E5
  distanceKm: string;
  radiusKm: string;
  // E6
  isFood: boolean;
  foodHoursLeft: number | null;
  foodMinHours: number;
  // E7
  donationAvailable: number;
  // E8
  rejectedRecently: boolean;
}

/** Filter E1–E8 dijalankan SEBELUM pemeringkatan; semua alasan gagal disimpan (FR-121). */
export function evaluateFilters(f: CandidateFacts): { eligible: boolean; failed: string[]; allocation: number } {
  const failed: string[] = [];
  if (!f.donationVerified || f.donationFlagged || !f.donorVerified) failed.push('E1: hibah/Donatur belum terverifikasi atau bertanda');
  if (!f.requestVerified || f.requestRemaining <= 0 || !f.organizationVerified || f.requestFlagged) failed.push('E2: pengajuan/organisasi tidak memenuhi syarat');
  if (!f.sameItem) failed.push('E3: item katalog berbeda');
  if (f.donorIsCpOfOrg) failed.push('E4: Donatur adalah CP organisasi ini (BR-17)');
  if (f.adminConflict) failed.push('E4: konflik kepentingan Admin (BR-29)');
  if (dec(f.distanceKm).gt(f.radiusKm)) failed.push(`E5: jarak ${f.distanceKm.replace('.', ',')} km di luar radius ${f.radiusKm} km`);
  if (f.isFood && (f.foodHoursLeft === null || f.foodHoursLeft < f.foodMinHours)) failed.push(`E6: sisa layak makanan < ${f.foodMinHours} jam`);
  const allocation = Math.min(f.donationAvailable, f.requestRemaining);
  if (allocation < 1) failed.push('E7: jumlah alokasi < 1');
  if (f.rejectedRecently) failed.push('E8: pasangan ditolak Donatur dalam 30 hari terakhir');
  return { eligible: failed.length === 0, failed, allocation: Math.max(0, allocation) };
}

export interface RankKey {
  aidRequestId: string;
  sStored: string;
  distanceKm: string;
  firstVerifiedAt: string;
}

/** Urutan total: S_simpan ↓, jarak ↑, waktu terverifikasi pertama ↑, ID pengajuan ↑ (SKPL §8.5). */
export function compareCandidates(a: RankKey, b: RankKey): number {
  const s = dec(b.sStored).comparedTo(a.sStored);
  if (s !== 0) return s;
  const d = dec(a.distanceKm).comparedTo(b.distanceKm);
  if (d !== 0) return d;
  const t = new Date(a.firstVerifiedAt).getTime() - new Date(b.firstVerifiedAt).getTime();
  if (t !== 0) return t < 0 ? -1 : 1;
  return a.aidRequestId < b.aidRequestId ? -1 : a.aidRequestId > b.aidRequestId ? 1 : 0;
}

export function rankCandidates<T extends RankKey>(xs: T[]): T[] {
  return [...xs].sort(compareCandidates);
}
