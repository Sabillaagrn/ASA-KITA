import { Inject, Injectable, Logger, Module } from '@nestjs/common';
import { sql } from 'kysely';
import { DatabaseService, Db } from '../../database/database.service';
import { Clock, DAY, HOUR } from '../../infrastructure/clock/clock';
import { OBJECT_STORAGE, ObjectStorage } from '../../infrastructure/storage/object-storage';
import { AuditService, SYSTEM_ACTOR } from '../audit/audit.service';
import { AccountDeletionService } from '../auth/account-deletion.service';
import { AuthModule } from '../auth/auth.module';
import { MatchCancellationService } from '../domain/match-cancellation.service';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationsModule } from '../notifications/notifications.controller';
import { BusinessConfigService } from '../platform/business-config.service';
import { OutboxService } from '../platform/outbox.service';
import { TransitionsService } from '../platform/transitions.service';
import { ShipmentsModule } from '../shipments/shipments.module';
import { ShipmentsService } from '../shipments/shipments.service';

const BATCH = 100;
/** T-ITM-08: makanan kedaluwarsa bila best_before − now < 2 jam (state machine §3). */
export const FOOD_EXPIRY_MARGIN_HOURS = 2;
const FOOD_EXPIRABLE = ['DIAJUKAN', 'PERLU_REVISI', 'TERVERIFIKASI', 'DALAM_PROSES'] as const;

export interface JobResult {
  processed: number;
  [k: string]: unknown;
}

/**
 * Logika job terjadwal (state machine §10). Tidak bergantung pada pg-boss sehingga dapat diuji langsung.
 * Pola: kandidat dipilih tanpa kunci, lalu setiap baris diproses dalam transaksinya sendiri dengan urutan kunci baku
 * (donations → aid_requests → matches → shipments → shipping_quotes) dan kondisi DICEK ULANG di dalam kunci.
 * Hasilnya setara FOR UPDATE SKIP LOCKED: dua worker atau endpoint paralel tidak menghasilkan transisi ganda.
 */
@Injectable()
export class JobsService {
  private readonly log = new Logger('Jobs');

  constructor(
    private readonly database: DatabaseService,
    private readonly clock: Clock,
    private readonly config: BusinessConfigService,
    private readonly audit: AuditService,
    private readonly transitions: TransitionsService,
    private readonly outbox: OutboxService,
    private readonly matchCancel: MatchCancellationService,
    private readonly shipments: ShipmentsService,
    private readonly deletion: AccountDeletionService,
    private readonly notifications: NotificationsService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  private get db(): Db {
    return this.database.db;
  }

  private async each(ids: string[], fn: (id: string) => Promise<boolean>): Promise<number> {
    let n = 0;
    for (const id of ids) {
      try {
        if (await fn(id)) n++;
      } catch (e) {
        this.log.warn(`baris ${id} gagal diproses: ${(e as Error).message}`);
      }
    }
    return n;
  }

  /** match.expire — T-MAT-04: DICOCOKKAN lewat response_deadline → KEDALUWARSA; pengajuan & hibah dilepas. */
  async expireMatches(): Promise<JobResult> {
    const now = this.clock.now();
    const rows = await this.db.selectFrom('matches').select('id').where('status', '=', 'DICOCOKKAN').where('response_deadline', '<=', now).orderBy('response_deadline').limit(BATCH).execute();
    const processed = await this.each(rows.map((r) => r.id), (id) =>
      this.database.transaction(async (tx) => {
        const m = await tx.selectFrom('matches').select('response_deadline').where('id', '=', id).executeTakeFirst();
        if (!m || m.response_deadline > this.clock.now()) return false;
        return this.matchCancel.endPendingMatch(tx, id, 'KEDALUWARSA', 'TENGGAT_RESPONS_LEWAT', SYSTEM_ACTOR);
      }),
    );
    return { processed, candidates: rows.length };
  }

  /** quote.expire — T-QUO-04 + T-SHP-05/09. */
  async expireQuotes(): Promise<JobResult> {
    const rows = await this.db.selectFrom('shipping_quotes').select('id').where('status', '=', 'DIAJUKAN').where('deadline', '<=', this.clock.now()).orderBy('deadline').limit(BATCH).execute();
    const processed = await this.each(rows.map((r) => r.id), (id) => this.database.transaction((tx) => this.shipments.expireQuoteTx(tx, id)));
    return { processed, candidates: rows.length };
  }

  /**
   * food.expire — T-ITM-08: makanan dengan best_before − now < 2 jam dan belum DIKIRIM → KEDALUWARSA.
   * Matching DICOCOKKAN → DIBATALKAN (T-MAT-06); pengiriman pra-DIKIRIM → DIBATALKAN (T-SHP-11); pengajuan → TERVERIFIKASI.
   */
  async expireFood(): Promise<JobResult> {
    const limit = new Date(this.clock.now().getTime() + FOOD_EXPIRY_MARGIN_HOURS * HOUR);
    const rows = await this.db.selectFrom('donations').select('id').where('kind', '=', 'MAKANAN').where('status', 'in', [...FOOD_EXPIRABLE]).where('best_before', '<', limit).orderBy('best_before').limit(BATCH).execute();
    let skippedDispatched = 0;
    const processed = await this.each(rows.map((r) => r.id), (id) =>
      this.database.transaction(async (tx) => {
        const d = await tx.selectFrom('donations').select(['id', 'status', 'best_before', 'donor_account_id']).where('id', '=', id).forUpdate().executeTakeFirstOrThrow();
        const lim = new Date(this.clock.now().getTime() + FOOD_EXPIRY_MARGIN_HOURS * HOUR);
        if (!FOOD_EXPIRABLE.includes(d.status as (typeof FOOD_EXPIRABLE)[number]) || !d.best_before || d.best_before >= lim) return false;
        const active = await tx.selectFrom('matches').leftJoin('shipments', 'shipments.match_id', 'matches.id').select(['matches.id', 'matches.status', 'shipments.id as shipment_id', 'shipments.status as shipment_status']).where('matches.donation_id', '=', id).where('matches.status', 'in', ['DICOCOKKAN', 'DISETUJUI_DONATUR']).execute();
        // Sudah dalam perjalanan: tidak dikedaluwarsakan (state machine §3: "shipment terkait belum DIKIRIM").
        if (active.some((a) => a.shipment_status && ['DIKIRIM', 'DITERIMA', 'SELESAI'].includes(a.shipment_status))) {
          skippedDispatched++;
          return false;
        }
        for (const a of active) {
          if (a.status === 'DICOCOKKAN') await this.matchCancel.endPendingMatch(tx, a.id, 'DIBATALKAN', 'MAKANAN_KEDALUWARSA', SYSTEM_ACTOR, null, { releaseDonation: false });
          else if (a.shipment_id) await this.shipments.systemCancelTx(tx, a.shipment_id, 'MAKANAN_KEDALUWARSA', 'KEDALUWARSA');
        }
        const now = await tx.selectFrom('donations').select('status').where('id', '=', id).executeTakeFirstOrThrow();
        if (now.status !== 'KEDALUWARSA') {
          await tx.updateTable('donations').set({ status: 'KEDALUWARSA', version: sql`version + 1` }).where('id', '=', id).execute();
          await this.transitions.record(tx, { objectType: 'DONATION', objectId: id, from: now.status, to: 'KEDALUWARSA', code: 'T-ITM-08', action: 'ITEM_EXPIRED', actor: SYSTEM_ACTOR, reasonCode: 'BATAS_KONSUMSI' });
        }
        await this.outbox.emit(tx, 'ITEM_EXPIRED', 'DONATION', id, [{ accountId: d.donor_account_id, title: 'Hibah makanan kedaluwarsa', body: 'Hibah makanan Anda mendekati batas konsumsi sehingga ditutup otomatis.', linkType: 'DONATION', linkId: id }]);
        return true;
      }),
    );
    return { processed, candidates: rows.length, skippedDispatched };
  }

  /** invite.expire — T-CP-02: undangan CP Operasional DIUNDANG lewat TO-11 → NONAKTIF. */
  async expireInvites(): Promise<JobResult> {
    const rows = await this.db.selectFrom('cp_memberships').select('id').where('status', '=', 'DIUNDANG').where('invite_expires_at', 'is not', null).where('invite_expires_at', '<=', this.clock.now()).limit(BATCH).execute();
    const processed = await this.each(rows.map((r) => r.id), (id) =>
      this.database.transaction(async (tx) => {
        const m = await tx.selectFrom('cp_memberships').select(['status', 'invite_expires_at', 'account_id', 'invited_by']).where('id', '=', id).forUpdate().skipLocked().executeTakeFirst();
        if (!m || m.status !== 'DIUNDANG' || !m.invite_expires_at || m.invite_expires_at > this.clock.now()) return false;
        await tx.updateTable('cp_memberships').set({ status: 'NONAKTIF', invite_token_hash: null, version: sql`version + 1` }).where('id', '=', id).execute();
        await this.transitions.record(tx, { objectType: 'CP_MEMBERSHIP', objectId: id, personAccountId: m.account_id, from: 'DIUNDANG', to: 'NONAKTIF', code: 'T-CP-02', action: 'CP_INVITE_EXPIRED', actor: SYSTEM_ACTOR, reasonCode: 'TO-11' });
        return true;
      }),
    );
    return { processed, candidates: rows.length };
  }

  /** account.erase — T-ACC-08 (AccountDeletionService.processDue). */
  async eraseAccounts(): Promise<JobResult> {
    return { processed: await this.deletion.processDue() };
  }

  /** outbox.dispatch — outbox → notifikasi (dedup). */
  async dispatchOutbox(): Promise<JobResult> {
    const r = await this.notifications.dispatchOutbox();
    return { processed: r.events, ...r };
  }

  /**
   * retention.run (§9 keamanan, FR-129). Diterapkan: foto KTP 30 hari setelah keputusan final (TERVERIFIKASI,
   * atau DITOLAK yang masa bandingnya lewat tanpa banding), notifikasi dibaca > 180 hari. Subjek di bawah legal hold dilewati.
   * Belum diterapkan (dicatat di dokumen): dokumen organisasi nonaktif, foto bukti, change_history, arsip audit.
   */
  async runRetention(): Promise<JobResult> {
    const cfg = (await this.config.active(this.db)).params.retention;
    const now = this.clock.now();
    const ktpCut = new Date(now.getTime() - cfg.ktpDaysAfterFinalDecision * DAY);
    // KTP subjek (Donatur: id akun; CP: id keanggotaan) yang keputusan TERAKHIRNYA final dan lebih tua dari batas retensi.
    const ktp = (
      await sql<{ id: string; storage_key: string | null; owner_account_id: string }>`
        select f.id, f.storage_key, f.owner_account_id
        from files f
        join lateral (
          select vd.id, vd.decision, vd.decided_at, vd.appeal_window_ends_at
          from verification_decisions vd
          where vd.subject_type in ('DONATUR', 'CP') and vd.subject_id = f.subject_id
          order by vd.decided_at desc limit 1
        ) last on true
        where f.kind = 'KTP' and f.status = 'AKTIF'
          and (
            (last.decision = 'TERVERIFIKASI' and last.decided_at < ${ktpCut})
            or (last.decision = 'DITOLAK' and last.appeal_window_ends_at < ${ktpCut}
                and not exists (select 1 from appeals a where a.decision_id = last.id))
          )
          and not exists (select 1 from legal_holds h where h.subject_type = 'AKUN' and h.subject_id = f.owner_account_id and h.status = 'AKTIF')
        limit ${BATCH}`.execute(this.db)
    ).rows;
    const keys: string[] = [];
    let ktpDeleted = 0;
    for (const f of ktp) {
      await this.database.transaction(async (tx) => {
        const upd = await tx.updateTable('files').set({ status: 'DIHAPUS', wrapped_dek: null, storage_key: null, deleted_at: now }).where('id', '=', f.id).where('status', '=', 'AKTIF').returning('id').executeTakeFirst();
        if (!upd) return;
        await this.audit.record(tx, { actor: SYSTEM_ACTOR, action: 'FILE_RETENTION_DELETED', objectType: 'FILE', objectId: f.id, reasonCode: 'KTP_30_HARI' });
        if (f.storage_key) keys.push(f.storage_key);
        ktpDeleted++;
      });
    }
    for (const k of keys) await this.storage.delete(k).catch(() => undefined);
    const notifCut = new Date(now.getTime() - cfg.notificationsDaysAfterRead * DAY);
    const del = await this.db.deleteFrom('notifications').where('read_at', '<', notifCut).executeTakeFirst();
    return { processed: ktpDeleted + Number(del.numDeletedRows), ktpDeleted, notificationsDeleted: Number(del.numDeletedRows) };
  }

  /** audit.verify — verifikasi harian rantai hash (FR-073); hasil dicatat sebagai AUDIT_INTEGRITY_CHECKED oleh SISTEM. */
  async verifyAudit(): Promise<JobResult> {
    const v = await this.audit.verifyChain(this.db);
    await this.database.transaction((tx) => this.audit.record(tx, { actor: SYSTEM_ACTOR, action: 'AUDIT_INTEGRITY_CHECKED', objectType: 'AUDIT_LOG', reasonCode: v.ok ? 'OK' : 'BROKEN' }));
    if (!v.ok) this.log.error(`Rantai audit RUSAK pada id ${v.brokenAtId}`);
    return { processed: v.checked, ok: v.ok, brokenAtId: v.brokenAtId };
  }
}

/** Definisi job: nama antrean pg-boss, jadwal cron (zona Asia/Jakarta), fungsi. */
export const JOB_DEFINITIONS: { name: string; cron: string; run: (j: JobsService) => Promise<JobResult> }[] = [
  { name: 'match.expire', cron: '* * * * *', run: (j) => j.expireMatches() },
  { name: 'quote.expire', cron: '* * * * *', run: (j) => j.expireQuotes() },
  { name: 'food.expire', cron: '* * * * *', run: (j) => j.expireFood() },
  { name: 'outbox.dispatch', cron: '* * * * *', run: (j) => j.dispatchOutbox() },
  { name: 'invite.expire', cron: '0 * * * *', run: (j) => j.expireInvites() },
  { name: 'account.erase', cron: '*/15 * * * *', run: (j) => j.eraseAccounts() },
  { name: 'retention.run', cron: '0 2 * * *', run: (j) => j.runRetention() },
  { name: 'audit.verify', cron: '0 3 * * *', run: (j) => j.verifyAudit() },
];

@Module({ imports: [AuthModule, ShipmentsModule, NotificationsModule], providers: [JobsService], exports: [JobsService] })
export class JobsModule {}
