import { Injectable } from '@nestjs/common';
import type { Tx } from '../../database/database.service';
import { AuditActorRef, AuditService, ChangeContent } from '../audit/audit.service';

export interface TransitionRecord {
  objectType: 'ACCOUNT' | 'DONOR_PROFILE' | 'ORGANIZATION' | 'CP_MEMBERSHIP' | 'AID_REQUEST' | 'DONATION' | 'MATCH' | 'SHIPMENT' | 'SHIPPING_QUOTE' | 'APPEAL' | 'REPORT' | 'LEGAL_HOLD' | 'ADMIN_REQUEST';
  objectId: string;
  personAccountId?: string | null;
  from: string | null;
  to: string;
  code: string;
  action: string;
  actor: AuditActorRef;
  reasonCode?: string | null;
  requestId?: string | null;
  change?: ChangeContent;
}

/** Mencatat riwayat status (FR-017) + audit (I-8) untuk setiap transisi. */
@Injectable()
export class TransitionsService {
  constructor(private readonly audit: AuditService) {}

  async record(tx: Tx, t: TransitionRecord): Promise<void> {
    await tx
      .insertInto('status_transitions')
      .values({
        object_type: t.objectType,
        object_id: t.objectId,
        from_status: t.from,
        to_status: t.to,
        transition_code: t.code,
        actor_kind: t.actor.accountId ? 'AKUN' : 'SISTEM',
        actor_account_id: t.actor.accountId,
        reason_code: t.reasonCode ?? null,
      })
      .execute();
    await this.audit.record(tx, {
      actor: t.actor,
      action: t.action,
      objectType: t.objectType,
      objectId: t.objectId,
      personAccountId: t.personAccountId,
      oldStatus: t.from,
      newStatus: t.to,
      reasonCode: t.reasonCode ?? t.code,
      requestId: t.requestId,
      change: t.change,
    });
  }
}
