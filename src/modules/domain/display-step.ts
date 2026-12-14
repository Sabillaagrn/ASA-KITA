/**
 * Pemetaan tampilan 4 langkah (SKPL §7.5) — fungsi murni, diuji dengan tabel kombinasi.
 * Pengiriman aktif terakhir (bila ada) menentukan langkah; GAGAL → kembali ke langkah 2.
 */
export interface DisplayStep {
  step: 1 | 2 | 3 | 4 | null;
  label: string;
  tone: 'normal' | 'warning' | 'danger' | 'success';
}

export function displayStep(requestStatus: string, matchStatus: string | null, shipmentStatus: string | null, qty?: { fulfilled: number; requested: number }): DisplayStep {
  const partial = qty && qty.fulfilled > 0 && qty.fulfilled < qty.requested ? ` (${qty.fulfilled} dari ${qty.requested} terpenuhi)` : '';
  if (requestStatus === 'DITOLAK') return { step: null, label: 'Ditolak', tone: 'danger' };
  if (requestStatus === 'DIBATALKAN') return { step: null, label: 'Dibatalkan', tone: 'danger' };
  if (requestStatus === 'TERPENUHI') return { step: 4, label: 'Selesai', tone: 'success' };
  if (requestStatus === 'DIAJUKAN') return { step: 1, label: 'Diajukan', tone: 'normal' };
  if (requestStatus === 'PERLU_REVISI') return { step: 1, label: 'Perlu revisi', tone: 'warning' };
  if (shipmentStatus) {
    switch (shipmentStatus) {
      case 'MENUNGGU_RINCIAN':
        return { step: 2, label: `Menunggu rincian pengiriman${partial}`, tone: 'normal' };
      case 'MENUNGGU_PERSETUJUAN_ONGKIR':
      case 'MENUNGGU_PERSETUJUAN_ULANG':
        return { step: 2, label: 'Perlu persetujuan ongkir', tone: 'warning' };
      case 'SIAP_DIKIRIM':
      case 'KURIR_DIPESAN':
      case 'DIKIRIM':
        return { step: 3, label: `Dikirim${partial}`, tone: 'normal' };
      case 'DITERIMA':
        return { step: 3, label: 'Menunggu pemeriksaan Admin', tone: 'normal' };
      case 'SELESAI':
        return { step: 4, label: `Selesai${partial}`, tone: 'success' };
      case 'GAGAL':
        return { step: 2, label: 'Pengiriman gagal, menunggu donatur lain', tone: 'warning' };
      default:
        break; // DIBATALKAN → ikuti status pengajuan
    }
  }
  if (matchStatus === 'DICOCOKKAN') return { step: 2, label: `Menunggu persetujuan Donatur${partial}`, tone: 'normal' };
  return { step: 2, label: `Terverifikasi, menunggu hibah yang cocok${partial}`, tone: 'normal' };
}
