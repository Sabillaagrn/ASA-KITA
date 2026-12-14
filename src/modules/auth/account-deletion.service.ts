import { Inject, Injectable, Logger } from '@nestjs/common';
import { sql } from 'kysely';
import { AppError } from '../../common/errors/app-error';
import type { Actor } from '../../common/request-context';
import { DatabaseService, Tx } from '../../database/database.service';
import { Clock, HOUR, addMs } from '../../infrastructure/clock/clock';
import { OBJECT_STORAGE, ObjectStorage } from '../../infrastructure/storage/object-storage';
import { SYSTEM_ACTOR, auditActorOf } from '../audit/audit.service';
import { BusinessConfigService } from '../platform/business-config.service';
import { TransitionsService } from '../platform/transitions.service';
import { SessionService } from './session.service';

/**
 * Penghapusan akun (FR-068, T-ACC-07/08/09, keamanan §8).
 * Dibedakan tegas dari: pseudonimisasi (audit tetap, pemetaan pseudonim dihapus), retensi (job terpisah),
 * dan legal hold (menunda penghapusan).
 */
@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger('AccountDeletion');
  constructor(
    private readonly database: DatabaseService,
    private readonly clock: Clock,
    private readonly config: BusinessConfigService,
    private readonly transitions: TransitionsService,
    private readonly sessions: SessionService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  async blockingReasons(tx: Tx, accountId: string): Promise<string[]> {
    const reasons: string[] = [];
    const donations = await tx
      .selectFrom('donations')
      .select('id')
      .where('donor_account_id', '=', accountId)
      .where('status', 'in', ['DIAJUKAN', 'PERLU_REVISI', 'TERVERIFIKASI', 'DALAM_PROSES'])
      .limit(1)
      .execute();
    if (donations.length) reasons.push('HIBAH_BELUM_SELESAI');
    const ships = await tx
      .selectFrom('shipments')
      .innerJoin('matches', 'matches.id', 'shipments.match_id')
      .innerJoin('donations', 'donations.id', 'matches.donation_id')
      .select('shipments.id')
      .where('donations.donor_account_id', '=', accountId)
      .where('shipments.status', 'not in', ['SELESAI', 'GAGAL', 'DIBATALKAN'])
      .limit(1)
      .execute();
    if (ships.length) reasons.push('PENGIRIMAN_BELUM_SELESAI');
    const m = await tx.selectFrom('cp_memberships').select(['id', 'role', 'organization_id']).where('account_id', '=', accountId).where('status', 'not in', ['NONAKTIF', 'DITOLAK']).executeTakeFirst();
    if (m?.role === 'PRIMARY') {
      const activeReq = await tx.selectFrom('aid_requests').select('id').where('organization_id', '=', m.organization_id).where('status', '=', 'DALAM_PROSES').limit(1).execute();
      if (activeReq.length) reasons.push('PENGAJUAN_ORGANISASI_DALAM_PROSES');
    }
    const hold = await tx.selectFrom('legal_holds').select('id').where('subject_type', '=', 'AKUN').where('subject_id', '=', accountId).where('status', '=', 'AKTIF').limit(1).execute();
    if (hold.length) reasons.push('LEGAL_HOLD');
    return reasons;
  }

  async request(actor: Actor, requestId: string) {
    if (actor.accountType === 'ADMIN') throw new AppError('FORBIDDEN', 'Akun Admin dinonaktifkan lewat tata kelola Admin, bukan dihapus sendiri.');
    const cfg = await this.config.active(this.database.db);
    return this.database.transaction(async (tx) => {
      const acc = await tx.selectFrom('accounts').select(['id', 'status']).where('id', '=', actor.accountId).forUpdate().executeTakeFirstOrThrow();
      if (!['AKTIF', 'NONAKTIF'].includes(acc.status)) throw new AppError('TRANSITION_NOT_ALLOWED', 'Permintaan hapus akun sudah diajukan.', { currentStatus: acc.status, transition: 'T-ACC-07' });
      const reasons = await this.blockingReasons(tx, acc.id);
      if (reasons.includes('LEGAL_HOLD')) throw new AppError('LEGAL_HOLD_ACTIVE', 'Penghapusan akun ditunda. Admin akan menghubungi Anda.');
      if (reasons.length) throw new AppError('ACTIVE_TRANSACTIONS', 'Akun belum dapat dihapus karena masih ada transaksi berjalan.', { blocking: reasons });
      const m = await tx.selectFrom('cp_memberships').select(['id', 'role', 'organization_id']).where('account_id', '=', acc.id).where('status', 'not in', ['NONAKTIF', 'DITOLAK']).executeTakeFirst();
      if (m?.role === 'PRIMARY') {
        const others = await tx.selectFrom('cp_memberships').select('id').where('organization_id', '=', m.organization_id).where('role', '=', 'OPERATIONAL').where('status', '=', 'TERVERIFIKASI').limit(1).execute();
        if (others.length) throw new AppError('PRIMARY_CP_TRANSFER_REQUIRED');
      }
      const scheduledFor = addMs(this.clock.now(), cfg.params.timeouts.TO09_accountDeletionHours * HOUR);
      await tx.updateTable('accounts').set({ status: 'DALAM_PENGHAPUSAN', deletion_requested_at: this.clock.now(), deletion_scheduled_for: scheduledFor, version: sql`version + 1` }).where('id', '=', acc.id).execute();
      await this.transitions.record(tx, { objectType: 'ACCOUNT', objectId: acc.id, personAccountId: acc.id, from: acc.status, to: 'DALAM_PENGHAPUSAN', code: 'T-ACC-07', action: 'ACCOUNT_DELETION_REQUESTED', actor: auditActorOf(actor), requestId });
      return { status: 'DALAM_PENGHAPUSAN', scheduledFor };
    });
  }

  async cancel(actor: Actor, requestId: string): Promise<void> {
    await this.database.transaction(async (tx) => {
      const acc = await tx.selectFrom('accounts').select(['id', 'status']).where('id', '=', actor.accountId).forUpdate().executeTakeFirstOrThrow();
      if (acc.status !== 'DALAM_PENGHAPUSAN') throw new AppError('TRANSITION_NOT_ALLOWED', undefined, { currentStatus: acc.status, transition: 'T-ACC-09' });
      await tx.updateTable('accounts').set({ status: 'AKTIF', deletion_requested_at: null, deletion_scheduled_for: null, version: sql`version + 1` }).where('id', '=', acc.id).execute();
      await this.transitions.record(tx, { objectType: 'ACCOUNT', objectId: acc.id, personAccountId: acc.id, from: 'DALAM_PENGHAPUSAN', to: 'AKTIF', code: 'T-ACC-09', action: 'ACCOUNT_DELETION_CANCELLED', actor: auditActorOf(actor), requestId });
    });
  }

  /** Job `account.erase`: jalankan T-ACC-08 untuk akun yang jadwalnya lewat. Mengembalikan jumlah akun yang dihapus. */
  async processDue(): Promise<number> {
    const due = await this.database.db
      .selectFrom('accounts')
      .select('id')
      .where('status', '=', 'DALAM_PENGHAPUSAN')
      .where('deletion_scheduled_for', '<=', this.clock.now())
      .limit(50)
      .execute();
    let n = 0;
    for (const { id } of due) {
      try {
        const keys = await this.database.transaction((tx) => this.erase(tx, id));
        for (const k of keys) await this.storage.delete(k).catch(() => undefined);
        if (keys.length >= 0) n++;
      } catch (e) {
        this.logger.warn(`Penghapusan akun tertunda: ${(e as Error).message}`);
      }
    }
    return n;
  }

  /** T-ACC-08. Mengembalikan storage key yang harus dihapus setelah commit. */
  async erase(tx: Tx, accountId: string): Promise<string[]> {
    const acc = await tx.selectFrom('accounts').select(['id', 'status']).where('id', '=', accountId).forUpdate().skipLocked().executeTakeFirst();
    if (!acc || acc.status !== 'DALAM_PENGHAPUSAN') return [];
    const reasons = await this.blockingReasons(tx, accountId);
    if (reasons.length) throw new Error(`terblokir: ${reasons.join(',')}`);
    // Catat transisi selagi pseudonim masih ada, lalu putus pemetaan.
    await this.transitions.record(tx, { objectType: 'ACCOUNT', objectId: accountId, personAccountId: accountId, from: 'DALAM_PENGHAPUSAN', to: 'DIHAPUS', code: 'T-ACC-08', action: 'ACCOUNT_DELETED', actor: SYSTEM_ACTOR });

    const m = await tx.selectFrom('cp_memberships').select(['id', 'role', 'organization_id']).where('account_id', '=', accountId).where('status', 'not in', ['NONAKTIF', 'DITOLAK']).executeTakeFirst();
    if (m) {
      await tx.updateTable('cp_memberships').set({ status: 'NONAKTIF', position_title: null, invited_phone_hmac: null }).where('id', '=', m.id).execute();
      await tx.deleteFrom('cp_permissions').where('membership_id', '=', m.id).execute();
      if (m.role === 'PRIMARY') {
        const org = await tx.selectFrom('organizations').select(['id', 'status']).where('id', '=', m.organization_id).forUpdate().executeTakeFirstOrThrow();
        if (org.status !== 'NONAKTIF') {
          await tx.updateTable('organizations').set({ status: 'NONAKTIF', version: sql`version + 1` }).where('id', '=', org.id).execute();
          await tx.updateTable('aid_requests').set({ status: 'DIBATALKAN', cancel_reason_code: 'ORGANISASI_NONAKTIF' }).where('organization_id', '=', org.id).where('status', 'in', ['DIAJUKAN', 'PERLU_REVISI', 'TERVERIFIKASI']).execute();
          await this.transitions.record(tx, { objectType: 'ORGANIZATION', objectId: org.id, from: org.status, to: 'NONAKTIF', code: 'T-ORG-09', action: 'ORG_DEACTIVATED', actor: SYSTEM_ACTOR, reasonCode: 'CP_UTAMA_DIHAPUS' });
        }
      }
    }
    await tx.deleteFrom('donor_profiles').where('account_id', '=', accountId).execute();
    await tx.deleteFrom('consents').where('account_id', '=', accountId).execute();
    await tx.deleteFrom('sessions').where('account_id', '=', accountId).execute();
    await tx.deleteFrom('push_subscriptions').where('account_id', '=', accountId).execute();
    await tx.deleteFrom('otp_challenges').where('account_id', '=', accountId).execute();
    await tx.deleteFrom('notifications').where('account_id', '=', accountId).execute();
    await tx.updateTable('donations').set({ pickup_address_enc: null, pickup_lat: null, pickup_lng: null }).where('donor_account_id', '=', accountId).execute();
    await tx.updateTable('matches').set({ donor_label: null }).where('donation_id', 'in', tx.selectFrom('donations').select('id').where('donor_account_id', '=', accountId)).execute();
    // Redaksi riwayat perubahan yang memuat data akun ini (hash isi tetap, audit tidak berubah).
    await tx
      .updateTable('change_history')
      .set({ field_changes: JSON.stringify({ redacted: true }), free_text: JSON.stringify({ redacted: true }), redacted_at: this.clock.now() })
      .where(sql<boolean>`${accountId}::uuid = ANY(subject_account_ids)`)
      .where('redacted_at', 'is', null)
      .execute();
    // Crypto-shredding berkas milik akun.
    const files = await tx.selectFrom('files').select(['id', 'storage_key']).where('owner_account_id', '=', accountId).where('status', '<>', 'DIHAPUS').execute();
    await tx.updateTable('files').set({ status: 'DIHAPUS', wrapped_dek: null, storage_key: null, deleted_at: this.clock.now() }).where('owner_account_id', '=', accountId).execute();
    await tx.deleteFrom('pseudonyms').where('account_id', '=', accountId).execute();
    await tx
      .updateTable('accounts')
      .set({ status: 'DIHAPUS', name: '[dihapus]', phone_enc: null, phone_hmac: null, email_enc: null, password_hash: null, district_id: null, deletion_scheduled_for: null })
      .where('id', '=', accountId)
      .execute();
    await tx.insertInto('erasure_ledger').values({ account_id: accountId }).onConflict((oc) => oc.column('account_id').doNothing()).execute();
    await this.sessions.revokeAllForAccount(tx, accountId);
    return files.map((f) => f.storage_key).filter((k): k is string => Boolean(k));
  }
}
