import { Inject, Injectable, Logger } from '@nestjs/common';
import { sql } from 'kysely';
import { notFound } from '../../common/errors/app-error';
import { Paginated, decodeCursor, toPage } from '../../common/pagination/pagination';
import type { Actor } from '../../common/request-context';
import { DatabaseService, Db } from '../../database/database.service';
import { Clock } from '../../infrastructure/clock/clock';
import { CryptoService } from '../../infrastructure/crypto/crypto.service';
import { MESSAGE_SENDER, MessageSender } from '../../infrastructure/whatsapp/message-sender';
import type { OutboxNotification } from '../platform/outbox.service';

const MAX_OUTBOX_ATTEMPTS = 5;

/** Notifikasi dalam aplikasi (FR-019) + pengiriman outbox → notifikasi (TD-10, at-least-once, dedup). */
@Injectable()
export class NotificationsService {
  private readonly log = new Logger('Notifications');

  constructor(
    private readonly database: DatabaseService,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    @Inject(MESSAGE_SENDER) private readonly sender: MessageSender,
  ) {}

  private get db(): Db {
    return this.database.db;
  }

  async list(actor: Actor, q: { cursor?: string; limit?: number; unreadOnly?: boolean }) {
    const limit = q.limit ?? 20;
    const c = decodeCursor(q.cursor);
    let query = this.db
      .selectFrom('notifications')
      .select(['id', 'event_code', 'title', 'body', 'link_type', 'link_id', 'read_at', 'created_at'])
      .where('account_id', '=', actor.accountId)
      .where('channel', '=', 'DALAM_APLIKASI');
    if (q.unreadOnly) query = query.where('read_at', 'is', null);
    if (c) query = query.where((eb) => eb.or([eb('created_at', '<', new Date(c.t)), eb.and([eb('created_at', '=', new Date(c.t)), eb('id', '<', c.id)])]));
    const rows = await query.orderBy('created_at', 'desc').orderBy('id', 'desc').limit(limit + 1).execute();
    const unread = await this.db.selectFrom('notifications').select(sql<number>`count(*)::int`.as('n')).where('account_id', '=', actor.accountId).where('channel', '=', 'DALAM_APLIKASI').where('read_at', 'is', null).executeTakeFirstOrThrow();
    const page = toPage(rows, limit, (r) => ({ t: r.created_at.toISOString(), id: r.id }));
    return new Paginated(
      page.items.map((r) => ({ id: r.id, eventCode: r.event_code, title: r.title, body: r.body, link: r.link_type ? { type: r.link_type, id: r.link_id } : null, readAt: r.read_at, createdAt: r.created_at })),
      page.nextCursor,
      limit,
      { unreadCount: unread.n },
    );
  }

  async markRead(actor: Actor, id: string) {
    const row = await this.db
      .updateTable('notifications')
      .set({ read_at: sql`coalesce(read_at, ${this.clock.now()})` })
      .where('id', '=', id)
      .where('account_id', '=', actor.accountId) // hanya milik sendiri; lainnya 404 (anti-enumerasi)
      .returning(['id', 'read_at'])
      .executeTakeFirst();
    if (!row) throw notFound('Notifikasi');
    return { id: row.id, readAt: row.read_at };
  }

  /**
   * Proses batch outbox: buat baris notifikasi (DALAM_APLIKASI selalu; WHATSAPP bila diminta), dedup oleh
   * UNIQUE (outbox_event_id, account_id, channel). FOR UPDATE SKIP LOCKED agar beberapa worker aman paralel.
   */
  async dispatchOutbox(batchSize = 100): Promise<{ events: number; notifications: number; whatsappSent: number; failed: number }> {
    const created: { id: string; account_id: string; title: string; body: string }[] = [];
    let events = 0;
    let failed = 0;
    await this.database.transaction(async (tx) => {
      const rows = await tx
        .selectFrom('outbox_events')
        .select(['id', 'type', 'payload', 'attempts'])
        .where('processed_at', 'is', null)
        .where('attempts', '<', MAX_OUTBOX_ATTEMPTS)
        .orderBy('id')
        .limit(batchSize)
        .forUpdate()
        .skipLocked()
        .execute();
      for (const ev of rows) {
        events++;
        try {
          const list = ((ev.payload as { notifications?: OutboxNotification[] }).notifications ?? []).filter((n) => n.accountId);
          for (const n of list) {
            const channels: ('DALAM_APLIKASI' | 'WHATSAPP')[] = n.whatsapp ? ['DALAM_APLIKASI', 'WHATSAPP'] : ['DALAM_APLIKASI'];
            for (const channel of channels) {
              const ins = await tx
                .insertInto('notifications')
                .values({ account_id: n.accountId, outbox_event_id: ev.id, event_code: ev.type, title: n.title.slice(0, 120), body: n.body.slice(0, 500), link_type: n.linkType ?? null, link_id: n.linkId ?? null, channel, status: channel === 'DALAM_APLIKASI' ? 'TERKIRIM' : 'ANTRE' })
                .onConflict((oc) => oc.columns(['outbox_event_id', 'account_id', 'channel']).doNothing())
                .returning(['id', 'account_id', 'title', 'body', 'channel'])
                .executeTakeFirst();
              if (ins && ins.channel === 'WHATSAPP') created.push(ins);
            }
          }
          await tx.updateTable('outbox_events').set({ processed_at: this.clock.now(), attempts: sql`attempts + 1` }).where('id', '=', ev.id).execute();
        } catch (e) {
          failed++;
          // Akun terhapus (FK) dsb.: catat dan coba lagi hingga batas percobaan.
          await tx.updateTable('outbox_events').set({ attempts: sql`attempts + 1`, last_error: String((e as Error).message).slice(0, 200) }).where('id', '=', ev.id).execute();
        }
      }
    });
    // Kirim WhatsApp di luar transaksi (penyedia eksternal). Gagal → status GAGAL, tidak mengulang isi notifikasi in-app.
    let whatsappSent = 0;
    for (const n of created) {
      const acc = await this.db.selectFrom('accounts').select(['phone_enc', 'status']).where('id', '=', n.account_id).executeTakeFirst();
      const phone = acc && acc.status !== 'DIHAPUS' ? this.crypto.decrypt(acc.phone_enc) : null;
      try {
        if (!phone) throw new Error('NO_PHONE');
        await this.sender.send(phone, 'NOTIFIKASI', { title: n.title, body: n.body });
        await this.db.updateTable('notifications').set({ status: 'TERKIRIM', attempts: sql`attempts + 1` }).where('id', '=', n.id).execute();
        whatsappSent++;
      } catch (e) {
        await this.db.updateTable('notifications').set({ status: 'GAGAL', attempts: sql`attempts + 1`, last_error_code: String((e as Error).message).slice(0, 40) }).where('id', '=', n.id).execute();
        this.log.warn(`WhatsApp gagal untuk notifikasi ${n.id}`);
      }
    }
    return { events, notifications: created.length, whatsappSent, failed };
  }
}
