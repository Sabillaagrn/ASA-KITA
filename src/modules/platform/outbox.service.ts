import { Injectable } from '@nestjs/common';
import type { Tx } from '../../database/database.service';

export interface OutboxNotification {
  accountId: string;
  title: string;
  body: string;
  linkType?: string;
  linkId?: string;
  whatsapp?: boolean;
}

/**
 * Pola outbox (TD-10): event ditulis dalam transaksi yang sama dengan perubahan data,
 * worker mengirimkannya setelah commit (at-least-once, dedup per outbox_event_id + akun + kanal).
 * Isi notifikasi dibuat dari presenter per audiens — payload untuk CP tidak memuat identitas Donatur.
 */
@Injectable()
export class OutboxService {
  async emit(tx: Tx, type: string, aggregateType: string, aggregateId: string, notifications: OutboxNotification[]): Promise<void> {
    await tx
      .insertInto('outbox_events')
      .values({ type, aggregate_type: aggregateType, aggregate_id: aggregateId, payload: JSON.stringify({ notifications }) })
      .execute();
  }
}
