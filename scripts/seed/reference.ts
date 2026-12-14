/**
 * Data referensi DUMMY untuk development & test (BUKAN data resmi; wajib diganti sebelum produksi).
 * Dipakai oleh `npm run seed` dan oleh test integration/e2e (fixture yang sama).
 * Semua baris diberi penanda "DUMMY" pada nama, dan ID kecamatan memakai prefiks `DEV-`.
 */
import type { Kysely } from 'kysely';
import type { DB } from '../../src/database/db.types';

export const DUMMY = '(DUMMY)';

/** Kecamatan contoh. Semua kecuali DEV-LUAR berada di dalam PILOT_BBOX default (-7.10,107.45,-6.75,107.85). */
export const SEED_DISTRICTS = [
  { id: 'DEV-CIBIRU', name: `Cibiru ${DUMMY}`, regency: 'Kota Bandung', centroid_lat: '-6.920000', centroid_lng: '107.720000', is_pilot: true },
  { id: 'DEV-UJUNGBERUNG', name: `Ujungberung ${DUMMY}`, regency: 'Kota Bandung', centroid_lat: '-6.913000', centroid_lng: '107.701000', is_pilot: true },
  { id: 'DEV-ARCAMANIK', name: `Arcamanik ${DUMMY}`, regency: 'Kota Bandung', centroid_lat: '-6.916000', centroid_lng: '107.676000', is_pilot: true },
  { id: 'DEV-ANTAPANI', name: `Antapani ${DUMMY}`, regency: 'Kota Bandung', centroid_lat: '-6.913000', centroid_lng: '107.661000', is_pilot: true },
  { id: 'DEV-COBLONG', name: `Coblong ${DUMMY}`, regency: 'Kota Bandung', centroid_lat: '-6.886000', centroid_lng: '107.613000', is_pilot: true },
  // Di luar wilayah uji coba — untuk menguji penolakan lokasi.
  { id: 'DEV-LUAR', name: `Luar Wilayah Uji ${DUMMY}`, regency: 'Kabupaten Bogor', centroid_lat: '-6.595000', centroid_lng: '106.816000', is_pilot: false },
] as const;

export const SEED_CATALOG = [
  { id: 'BRG-SELIMUT', name: `Selimut ${DUMMY}`, category: 'Perlengkapan tidur', unit: 'lembar', kind: 'BARANG' },
  { id: 'BRG-SARUNG', name: `Sarung ${DUMMY}`, category: 'Pakaian', unit: 'helai', kind: 'BARANG' },
  { id: 'BRG-BUKU-TULIS', name: `Buku tulis ${DUMMY}`, category: 'Alat tulis', unit: 'pak', kind: 'BARANG' },
  { id: 'BRG-POPOK-BAYI', name: `Popok bayi ${DUMMY}`, category: 'Perlengkapan bayi', unit: 'pak', kind: 'BARANG' },
  { id: 'MKN-NASI-KOTAK', name: `Nasi kotak ${DUMMY}`, category: 'Makanan siap saji', unit: 'kotak', kind: 'MAKANAN' },
  { id: 'MKN-ROTI', name: `Roti kemasan ${DUMMY}`, category: 'Makanan kemasan', unit: 'bungkus', kind: 'MAKANAN' },
  { id: 'MKN-SUSU-UHT', name: `Susu UHT ${DUMMY}`, category: 'Minuman kemasan', unit: 'kotak', kind: 'MAKANAN' },
] as const;

/** ID tetap agar seed idempoten dan test dapat merujuknya. */
export const COURIER_IDS = {
  KURIR_LOKAL_COD: '00000000-0000-4000-8000-00000000c001',
  KURIR_LOKAL_NON_COD: '00000000-0000-4000-8000-00000000c002',
  RELAWAN: '00000000-0000-4000-8000-00000000c003',
} as const;

export const SEED_COURIERS = [
  { id: COURIER_IDS.KURIR_LOKAL_COD, name: `Kurir Lokal Cibiru — bayar di tujuan ${DUMMY}`, type: 'KURIR_LOKAL', supports_cod: true },
  { id: COURIER_IDS.KURIR_LOKAL_NON_COD, name: `Kurir Lokal Ujungberung — dibayar saat pesan ${DUMMY}`, type: 'KURIR_LOKAL', supports_cod: false },
  { id: COURIER_IDS.RELAWAN, name: `Relawan ASA KITA Cibiru ${DUMMY}`, type: 'RELAWAN', supports_cod: false },
] as const;

/** Contoh kata terlarang (FR-087). Daftar resmi ditetapkan PM/moderator. `katadummyterlarang` dipakai test. */
export const SEED_BLOCKED_WORDS = ['goblok', 'tolol', 'bangsat', 'katadummyterlarang'] as const;

export async function seedReferenceData(db: Kysely<DB>): Promise<{ districts: number; catalog: number; couriers: number; blockedWords: number }> {
  for (const d of SEED_DISTRICTS) {
    await db
      .insertInto('districts')
      .values({ ...d })
      .onConflict((oc) => oc.column('id').doUpdateSet({ name: d.name, regency: d.regency, centroid_lat: d.centroid_lat, centroid_lng: d.centroid_lng, is_pilot: d.is_pilot }))
      .execute();
  }
  for (const c of SEED_CATALOG) {
    await db
      .insertInto('catalog_items')
      .values({ ...c, active: true })
      .onConflict((oc) => oc.column('id').doUpdateSet({ name: c.name, category: c.category, unit: c.unit }))
      .execute();
  }
  for (const c of SEED_COURIERS) {
    await db
      .insertInto('courier_services')
      .values({ ...c, active: true })
      .onConflict((oc) => oc.column('id').doUpdateSet({ name: c.name, type: c.type, supports_cod: c.supports_cod }))
      .execute();
  }
  for (const w of SEED_BLOCKED_WORDS) {
    await db.insertInto('blocked_words').values({ word: w, active: true }).onConflict((oc) => oc.column('word').doNothing()).execute();
  }
  return { districts: SEED_DISTRICTS.length, catalog: SEED_CATALOG.length, couriers: SEED_COURIERS.length, blockedWords: SEED_BLOCKED_WORDS.length };
}
