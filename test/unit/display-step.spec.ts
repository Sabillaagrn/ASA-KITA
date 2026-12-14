/** Tabel kombinasi SKPL v0.2 §7.5 (FR-017) — pemetaan 4 langkah tampilan. */
import { displayStep } from '../../src/modules/domain/display-step';

type Row = [string, string | null, string | null, number | null, string, string];
// [status pengajuan, status matching, status pengiriman, langkah, label (awalan), tone]
const TABLE: Row[] = [
  ['DIAJUKAN', null, null, 1, 'Diajukan', 'normal'],
  ['PERLU_REVISI', null, null, 1, 'Perlu revisi', 'warning'],
  ['TERVERIFIKASI', null, null, 2, 'Terverifikasi, menunggu hibah', 'normal'],
  ['DALAM_PROSES', 'DICOCOKKAN', null, 2, 'Menunggu persetujuan Donatur', 'normal'],
  ['DALAM_PROSES', 'DISETUJUI_DONATUR', 'MENUNGGU_RINCIAN', 2, 'Menunggu rincian pengiriman', 'normal'],
  ['DALAM_PROSES', 'DISETUJUI_DONATUR', 'MENUNGGU_PERSETUJUAN_ONGKIR', 2, 'Perlu persetujuan ongkir', 'warning'],
  ['DALAM_PROSES', 'DISETUJUI_DONATUR', 'MENUNGGU_PERSETUJUAN_ULANG', 2, 'Perlu persetujuan ongkir', 'warning'],
  ['DALAM_PROSES', 'DISETUJUI_DONATUR', 'SIAP_DIKIRIM', 3, 'Dikirim', 'normal'],
  ['DALAM_PROSES', 'DISETUJUI_DONATUR', 'KURIR_DIPESAN', 3, 'Dikirim', 'normal'],
  ['DALAM_PROSES', 'DISETUJUI_DONATUR', 'DIKIRIM', 3, 'Dikirim', 'normal'],
  ['DALAM_PROSES', 'DISETUJUI_DONATUR', 'DITERIMA', 3, 'Menunggu pemeriksaan Admin', 'normal'],
  ['TERVERIFIKASI', 'TUNTAS', 'SELESAI', 4, 'Selesai', 'success'],
  ['TERPENUHI', 'TUNTAS', 'SELESAI', 4, 'Selesai', 'success'],
  ['TERVERIFIKASI', 'DIBATALKAN', 'GAGAL', 2, 'Pengiriman gagal, menunggu donatur lain', 'warning'],
  ['TERVERIFIKASI', 'DIBATALKAN', 'DIBATALKAN', 2, 'Terverifikasi, menunggu hibah', 'normal'],
  ['DITOLAK', null, null, null, 'Ditolak', 'danger'],
  ['DIBATALKAN', 'DIBATALKAN', 'DIBATALKAN', null, 'Dibatalkan', 'danger'],
];

describe('displayStep (SKPL §7.5)', () => {
  it.each(TABLE)('pengajuan=%s matching=%s pengiriman=%s → langkah %s "%s"', (req, match, ship, step, label, tone) => {
    const r = displayStep(req, match, ship);
    expect(r.step).toBe(step);
    expect(r.label.startsWith(label)).toBe(true);
    expect(r.tone).toBe(tone);
  });

  it('pemenuhan sebagian menampilkan "x dari y terpenuhi" mengikuti pengiriman aktif terakhir', () => {
    expect(displayStep('DALAM_PROSES', 'DISETUJUI_DONATUR', 'DIKIRIM', { fulfilled: 20, requested: 50 }).label).toBe('Dikirim (20 dari 50 terpenuhi)');
    expect(displayStep('TERVERIFIKASI', 'TUNTAS', 'SELESAI', { fulfilled: 20, requested: 50 })).toEqual({ step: 4, label: 'Selesai (20 dari 50 terpenuhi)', tone: 'success' });
  });
  it('pemenuhan penuh/nol tidak menambah keterangan', () => {
    expect(displayStep('TERVERIFIKASI', null, null, { fulfilled: 0, requested: 50 }).label).toBe('Terverifikasi, menunggu hibah yang cocok');
    expect(displayStep('TERPENUHI', 'TUNTAS', 'SELESAI', { fulfilled: 50, requested: 50 }).label).toBe('Selesai');
  });
  it('status pengajuan akhir mengalahkan status pengiriman', () => {
    expect(displayStep('DITOLAK', 'DISETUJUI_DONATUR', 'DIKIRIM').step).toBeNull();
    expect(displayStep('TERPENUHI', null, 'DIKIRIM').step).toBe(4);
  });
});
