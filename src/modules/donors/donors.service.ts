import { Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { AppError } from '../../common/errors/app-error';
import type { Actor } from '../../common/request-context';
import { DatabaseService } from '../../database/database.service';
import { auditActorOf } from '../audit/audit.service';
import { TransitionsService } from '../platform/transitions.service';
import { AuditService } from '../audit/audit.service';
import type { CreateDonorProfileDto, UpdateDonorProfileDto } from './donors.dto';

@Injectable()
export class DonorsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly transitions: TransitionsService,
    private readonly audit: AuditService,
  ) {}

  async create(actor: Actor, dto: CreateDonorProfileDto, requestId: string) {
    if (actor.accountType === 'ADMIN') throw new AppError('FORBIDDEN', 'Akun Admin tidak dapat menjadi Donatur (BR-29).');
    if (actor.donor) throw new AppError('DUPLICATE', 'Profil Donatur sudah ada.');
    return this.database.transaction(async (tx) => {
      await tx.insertInto('donor_profiles').values({ account_id: actor.accountId, display_name: dto.displayName ?? null, is_anonymous: dto.isAnonymous }).execute();
      await this.transitions.record(tx, { objectType: 'DONOR_PROFILE', objectId: actor.accountId, personAccountId: actor.accountId, from: null, to: 'MENUNGGU_VERIFIKASI', code: 'T-DON-01', action: 'DONOR_REGISTERED', actor: { accountId: actor.accountId, role: 'DONATUR' }, requestId });
      await tx.updateTable('sessions').set({ active_role: 'DONATUR' }).where('id', '=', actor.sessionId).execute();
      return this.view(tx, actor.accountId);
    });
  }

  async view(db: any, accountId: string) {
    const p = await db.selectFrom('donor_profiles').selectAll().where('account_id', '=', accountId).executeTakeFirst();
    if (!p) throw new AppError('NOT_FOUND', 'Profil Donatur belum dibuat.');
    const lastDecision = await db
      .selectFrom('verification_decisions')
      .select(['decision', 'reason_code', 'decided_at', 'appeal_window_ends_at'])
      .where('subject_type', '=', 'DONATUR')
      .where('subject_id', '=', accountId)
      .orderBy('decided_at', 'desc')
      .executeTakeFirst();
    return {
      accountId,
      verificationStatus: p.verification_status,
      displayName: p.display_name,
      isAnonymous: p.is_anonymous,
      ktpRequired: p.ktp_required,
      verifiedAt: p.verified_at,
      version: p.version,
      lastDecision: lastDecision ? { decision: lastDecision.decision, reasonCode: lastDecision.reason_code, decidedAt: lastDecision.decided_at, appealWindowEndsAt: lastDecision.appeal_window_ends_at } : null,
    };
  }

  get(actor: Actor) {
    return this.view(this.database.db, actor.accountId);
  }

  async update(actor: Actor, dto: UpdateDonorProfileDto, requestId: string) {
    return this.database.transaction(async (tx) => {
      const p = await tx.selectFrom('donor_profiles').selectAll().where('account_id', '=', actor.accountId).forUpdate().executeTakeFirst();
      if (!p) throw new AppError('NOT_FOUND', 'Profil Donatur belum dibuat.');
      const set: Record<string, unknown> = {};
      if (dto.isAnonymous !== undefined) set.is_anonymous = dto.isAnonymous;
      if (dto.displayName !== undefined) set.display_name = dto.displayName;
      if (Object.keys(set).length) {
        await tx.updateTable('donor_profiles').set({ ...set, version: sql`version + 1` }).where('account_id', '=', actor.accountId).execute();
        // Tidak memengaruhi matching yang sudah disetujui (anonimitas disalin ke matches saat T-MAT-02).
        await this.audit.record(tx, { actor: auditActorOf(actor), action: 'DONOR_PREFERENCE_CHANGED', objectType: 'DONOR_PROFILE', personAccountId: actor.accountId, requestId, change: { fieldChanges: Object.entries(set).map(([field, v]) => ({ field, old: (p as any)[field], new: v })), subjectAccountIds: [actor.accountId] } });
      }
      return this.view(tx, actor.accountId);
    });
  }

  async resubmit(actor: Actor, requestId: string) {
    return this.database.transaction(async (tx) => {
      const p = await tx.selectFrom('donor_profiles').selectAll().where('account_id', '=', actor.accountId).forUpdate().executeTakeFirst();
      if (!p) throw new AppError('NOT_FOUND', 'Profil Donatur belum dibuat.');
      if (p.verification_status !== 'PERLU_REVISI') throw new AppError('TRANSITION_NOT_ALLOWED', undefined, { currentStatus: p.verification_status, transition: 'T-DON-04' });
      if (p.ktp_required) {
        const ktp = await tx.selectFrom('files').select('id').where('subject_type', '=', 'DONATUR').where('subject_id', '=', actor.accountId).where('kind', '=', 'KTP').where('status', '=', 'AKTIF').executeTakeFirst();
        if (!ktp) throw new AppError('EVIDENCE_REQUIRED', 'Admin meminta foto KTP. Unggah KTP terlebih dahulu.');
      }
      await tx.updateTable('donor_profiles').set({ verification_status: 'MENUNGGU_VERIFIKASI', version: sql`version + 1` }).where('account_id', '=', actor.accountId).execute();
      await this.transitions.record(tx, { objectType: 'DONOR_PROFILE', objectId: actor.accountId, personAccountId: actor.accountId, from: 'PERLU_REVISI', to: 'MENUNGGU_VERIFIKASI', code: 'T-DON-04', action: 'DONOR_RESUBMITTED', actor: auditActorOf(actor), requestId });
      return this.view(tx, actor.accountId);
    });
  }
}
