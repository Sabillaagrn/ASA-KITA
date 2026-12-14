import { Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import type { Tx } from '../../database/database.service';
import type { MatchStatus } from '../../database/db.types';
import { Clock } from '../../infrastructure/clock/clock';
import type { AuditActorRef } from '../audit/audit.service';
import { OutboxService } from '../platform/outbox.service';
import { TransitionsService } from '../platform/transitions.service';

/**
 * Efek berantai pengakhiran matching yang BELUM disetujui Donatur (T-MAT-03/04/06):
 * matching → status akhir; pengajuan & hibah DALAM_PROSES → TERVERIFIKASI (T-REQ-06, T-ITM-06).
 * Dipakai oleh: perubahan data organisasi (T-ORG-07), penangguhan, pembatalan pengajuan, penarikan hibah, job tenggat.
 * Urutan kunci baku: donations → aid_requests → matches (state machine §1.2).
 */
@Injectable()
export class MatchCancellationService {
  constructor(
    private readonly transitions: TransitionsService,
    private readonly outbox: OutboxService,
    private readonly clock: Clock,
  ) {}

  async endPendingMatch(
    tx: Tx,
    matchId: string,
    to: Extract<MatchStatus, 'DIBATALKAN' | 'KEDALUWARSA' | 'DITOLAK_DONATUR'>,
    reason: string,
    actor: AuditActorRef,
    requestId?: string | null,
    opts: { releaseDonation?: boolean; releaseRequest?: boolean; donorRejectReason?: string } = {},
  ): Promise<boolean> {
    const pre = await tx.selectFrom('matches').select(['donation_id', 'aid_request_id']).where('id', '=', matchId).executeTakeFirst();
    if (!pre) return false;
    const d = await tx.selectFrom('donations').select(['id', 'status', 'donor_account_id']).where('id', '=', pre.donation_id).forUpdate().executeTakeFirstOrThrow();
    const r = await tx.selectFrom('aid_requests').select(['id', 'status', 'organization_id']).where('id', '=', pre.aid_request_id).forUpdate().executeTakeFirstOrThrow();
    const m = await tx.selectFrom('matches').select(['id', 'status']).where('id', '=', matchId).forUpdate().executeTakeFirstOrThrow();
    if (m.status !== 'DICOCOKKAN') return false; // keputusan pertama berlaku
    const code = to === 'KEDALUWARSA' ? 'T-MAT-04' : to === 'DITOLAK_DONATUR' ? 'T-MAT-03' : 'T-MAT-06';
    const action = to === 'KEDALUWARSA' ? 'MATCH_EXPIRED' : to === 'DITOLAK_DONATUR' ? 'MATCH_REJECTED' : 'MATCH_CANCELLED';
    await tx
      .updateTable('matches')
      .set({ status: to, ended_at: this.clock.now(), decided_at: to === 'DITOLAK_DONATUR' ? this.clock.now() : null, end_reason: reason, donor_reject_reason: (opts.donorRejectReason as any) ?? null, version: sql`version + 1` })
      .where('id', '=', m.id)
      .execute();
    await this.transitions.record(tx, { objectType: 'MATCH', objectId: m.id, from: 'DICOCOKKAN', to, code, action, actor, reasonCode: reason, requestId });
    if ((opts.releaseRequest ?? true) && r.status === 'DALAM_PROSES') {
      await tx.updateTable('aid_requests').set({ status: 'TERVERIFIKASI', version: sql`version + 1` }).where('id', '=', r.id).execute();
      await this.transitions.record(tx, { objectType: 'AID_REQUEST', objectId: r.id, from: 'DALAM_PROSES', to: 'TERVERIFIKASI', code: 'T-REQ-06', action: 'REQUEST_RELEASED', actor, reasonCode: reason, requestId });
    }
    if ((opts.releaseDonation ?? true) && d.status === 'DALAM_PROSES') {
      await tx.updateTable('donations').set({ status: 'TERVERIFIKASI', version: sql`version + 1` }).where('id', '=', d.id).execute();
      await this.transitions.record(tx, { objectType: 'DONATION', objectId: d.id, from: 'DALAM_PROSES', to: 'TERVERIFIKASI', code: 'T-ITM-06', action: 'ITEM_RELEASED', actor, reasonCode: reason, requestId });
    }
    await this.outbox.emit(tx, 'MATCH_ENDED', 'MATCH', m.id, [
      { accountId: d.donor_account_id, title: 'Matching berakhir', body: `Matching hibah Anda berakhir (${reason}). Hibah kembali tersedia.`, linkType: 'DONATION', linkId: d.id },
    ]);
    return true;
  }

  async cancelPendingForOrganization(tx: Tx, orgId: string, reason: string, actor: AuditActorRef, requestId?: string | null): Promise<number> {
    const ms = await tx
      .selectFrom('matches')
      .innerJoin('aid_requests', 'aid_requests.id', 'matches.aid_request_id')
      .select('matches.id')
      .where('aid_requests.organization_id', '=', orgId)
      .where('matches.status', '=', 'DICOCOKKAN')
      .orderBy('matches.id')
      .execute();
    let n = 0;
    for (const m of ms) if (await this.endPendingMatch(tx, m.id, 'DIBATALKAN', reason, actor, requestId)) n++;
    return n;
  }

  async cancelPendingForDonor(tx: Tx, donorAccountId: string, reason: string, actor: AuditActorRef, requestId?: string | null): Promise<number> {
    const ms = await tx
      .selectFrom('matches')
      .innerJoin('donations', 'donations.id', 'matches.donation_id')
      .select('matches.id')
      .where('donations.donor_account_id', '=', donorAccountId)
      .where('matches.status', '=', 'DICOCOKKAN')
      .orderBy('matches.id')
      .execute();
    let n = 0;
    for (const m of ms) if (await this.endPendingMatch(tx, m.id, 'DIBATALKAN', reason, actor, requestId)) n++;
    return n;
  }
}
