/**
 * Integrasi audit (FR-073, I-8, BR-27) terhadap PostgreSQL nyata (DB asa_kita_test):
 * rantai hash berurutan, append-only via trigger, deteksi perubahan, pseudonim objek orang,
 * dan serialisasi rantai pada penulisan paralel (advisory lock).
 */
import { sql } from 'kysely';
import { DatabaseService } from '../../src/database/database.service';
import { AuditService, SYSTEM_ACTOR } from '../../src/modules/audit/audit.service';
import { Api, TestApp, createTestApp } from '../helpers/app';

describe('Rantai audit (integrasi PostgreSQL)', () => {
  let t: TestApp;
  let audit: AuditService;
  let database: DatabaseService;

  beforeAll(async () => {
    t = await createTestApp();
    audit = t.app.get(AuditService);
    database = t.app.get(DatabaseService);
  });
  afterAll(async () => t?.close());

  const write = (action: string, extra: Partial<Parameters<AuditService['record']>[1]> = {}) =>
    database.transaction((tx) => audit.record(tx, { actor: SYSTEM_ACTOR, action, objectType: 'SYSTEM', ...extra }));

  it('rantai valid setelah penulisan berurutan dan paralel (advisory lock menserialkan)', async () => {
    await write('TEST_A');
    await write('TEST_B');
    await Promise.all(Array.from({ length: 10 }, (_, i) => write(`TEST_PAR_${i}`)));
    const v = await audit.verifyChain(t.db);
    expect(v).toEqual({ ok: true, checked: expect.any(Number), brokenAtId: null });
    expect(v.checked).toBeGreaterThanOrEqual(12);
    // prev_hash baris pertama = genesis (32 byte nol)
    const first = await t.db.selectFrom('audit_log').select('prev_hash').orderBy('id').limit(1).executeTakeFirstOrThrow();
    expect(first.prev_hash.equals(Buffer.alloc(32, 0))).toBe(true);
  });

  it('audit_log append-only: UPDATE, DELETE, TRUNCATE ditolak trigger', async () => {
    await expect(sql`UPDATE audit_log SET action_code = 'X' WHERE id = (SELECT min(id) FROM audit_log)`.execute(t.db)).rejects.toThrow();
    await expect(sql`DELETE FROM audit_log WHERE id = (SELECT min(id) FROM audit_log)`.execute(t.db)).rejects.toThrow();
    await expect(sql`TRUNCATE audit_log`.execute(t.db)).rejects.toThrow();
  });

  it('pengubahan langsung (trigger dimatikan superuser) terdeteksi pada baris tepatnya', async () => {
    const target = await t.db.selectFrom('audit_log').select('id').where('action_code', '=', 'TEST_B').executeTakeFirstOrThrow();
    await sql`ALTER TABLE audit_log DISABLE TRIGGER audit_log_append_only`.execute(t.db);
    try {
      await sql`UPDATE audit_log SET reason_code = 'DIUBAH' WHERE id = ${target.id}`.execute(t.db);
      const v = await audit.verifyChain(t.db);
      expect(v.ok).toBe(false);
      expect(v.brokenAtId).toBe(String(target.id));
      // Kembalikan agar suite lain tidak terdampak.
      await sql`UPDATE audit_log SET reason_code = NULL WHERE id = ${target.id}`.execute(t.db);
    } finally {
      await sql`ALTER TABLE audit_log ENABLE TRIGGER audit_log_append_only`.execute(t.db);
    }
    expect((await audit.verifyChain(t.db)).ok).toBe(true);
  });

  it('objek orang memakai pseudonim; catatan bebas di change_history dapat diredaksi tanpa memutus rantai', async () => {
    const api = new Api(t);
    const { accountId } = await api.register('Uji Pseudonim');
    await write('TEST_PERSON', { objectType: 'ACCOUNT', objectId: accountId, personAccountId: accountId, change: { freeText: { note: 'catatan rahasia' }, subjectAccountIds: [accountId] } });
    const row = await t.db.selectFrom('audit_log').select(['object_ref', 'change_ref']).where('action_code', '=', 'TEST_PERSON').executeTakeFirstOrThrow();
    expect(row.object_ref).not.toBe(accountId);
    const ps = await t.db.selectFrom('pseudonyms').select('pseudonym').where('account_id', '=', accountId).executeTakeFirstOrThrow();
    expect(row.object_ref).toBe(ps.pseudonym);
    // Redaksi isi change_history (hak hapus) tidak menyentuh audit_log → rantai tetap utuh.
    await t.db.updateTable('change_history').set({ free_text: JSON.stringify({ redacted: true }), redacted_at: new Date() }).where('id', '=', row.change_ref!).execute();
    expect((await audit.verifyChain(t.db)).ok).toBe(true);
  });
});
