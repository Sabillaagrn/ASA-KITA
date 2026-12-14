/** Rantai hash audit (FR-073, TD-15): format kanonik & chainHash = SHA-256(prev ‖ kanonik). */
import { createHash } from 'node:crypto';
import { AuditService } from '../../src/modules/audit/audit.service';

const GENESIS = Buffer.alloc(32, 0);
const row = (o: Partial<Parameters<typeof AuditService.canonical>[0]> = {}) => ({
  at: new Date('2026-12-14T10:00:00.123Z'),
  actor_pseudonym: '0193b7c2-0000-7000-8000-0000000000a1',
  actor_role: 'ADMIN',
  action_code: 'ORG_VERIFIED',
  object_type: 'ORGANIZATION',
  object_ref: '0193b7c2-0000-7000-8000-0000000000c1',
  old_status: 'MENUNGGU_VERIFIKASI',
  new_status: 'TERVERIFIKASI',
  reason_code: 'T-ORG-03',
  change_ref: null,
  change_hash: null,
  ...o,
});

describe('AuditService.canonical', () => {
  it('array JSON berurutan tetap, waktu ISO milidetik, hash isi dalam hex', () => {
    const c = AuditService.canonical(row({ change_ref: 'cr-1', change_hash: Buffer.from('abcd', 'hex') }));
    expect(c).toBe(
      JSON.stringify(['2026-12-14T10:00:00.123Z', '0193b7c2-0000-7000-8000-0000000000a1', 'ADMIN', 'ORG_VERIFIED', 'ORGANIZATION', '0193b7c2-0000-7000-8000-0000000000c1', 'MENUNGGU_VERIFIKASI', 'TERVERIFIKASI', 'T-ORG-03', 'cr-1', 'abcd']),
    );
  });
  it('tidak memuat request_id maupun kolom lain di luar daftar (stabil terhadap kolom tambahan)', () => {
    const withExtra = { ...row(), request_id: 'req-xyz', id: '99' } as any;
    expect(AuditService.canonical(withExtra)).toBe(AuditService.canonical(row()));
  });
  it('null tetap null (aktor SISTEM tanpa pseudonim)', () => {
    expect(JSON.parse(AuditService.canonical(row({ actor_pseudonym: null })))[1]).toBeNull();
  });
});

describe('AuditService.chainHash', () => {
  it('= SHA-256(prev ‖ kanonik)', () => {
    const c = AuditService.canonical(row());
    expect(AuditService.chainHash(GENESIS, c).equals(createHash('sha256').update(GENESIS).update(c).digest())).toBe(true);
  });
  it('rantai 3 entri: mengubah satu field entri tengah memutus verifikasi dari entri itu', () => {
    const rows = [row({ reason_code: 'A' }), row({ reason_code: 'B' }), row({ reason_code: 'C' })];
    const hashes: Buffer[] = [];
    let prev: Buffer = GENESIS;
    for (const r of rows) {
      prev = AuditService.chainHash(prev, AuditService.canonical(r));
      hashes.push(prev);
    }
    const verify = (rs: typeof rows): number | null => {
      let p: Buffer = GENESIS;
      for (let i = 0; i < rs.length; i++) {
        const h = AuditService.chainHash(p, AuditService.canonical(rs[i]));
        if (!h.equals(hashes[i])) return i;
        p = hashes[i];
      }
      return null;
    };
    expect(verify(rows)).toBeNull();
    const tampered = rows.map((r, i) => (i === 1 ? { ...r, new_status: 'DITOLAK' } : r));
    expect(verify(tampered)).toBe(1);
  });
  it('urutan entri berpengaruh (prev hash berbeda)', () => {
    const a = AuditService.canonical(row({ reason_code: 'A' }));
    const b = AuditService.canonical(row({ reason_code: 'B' }));
    const ab = AuditService.chainHash(AuditService.chainHash(GENESIS, a), b);
    const ba = AuditService.chainHash(AuditService.chainHash(GENESIS, b), a);
    expect(ab.equals(ba)).toBe(false);
  });
});
