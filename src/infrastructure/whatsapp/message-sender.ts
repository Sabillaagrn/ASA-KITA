import { Logger } from '@nestjs/common';

/** Port pengiriman pesan WhatsApp (OTP, notifikasi penting). Penyedia nyata menunggu PD-04/RD-12. */
export interface MessageSender {
  send(toE164: string, template: string, params: Record<string, string>): Promise<void>;
}
export const MESSAGE_SENDER = Symbol('MESSAGE_SENDER');

/**
 * Adapter MOCK: tidak mengirim apa pun. Untuk development, OTP dicetak ke log server (nomor dimasking).
 * Pesan terakhir per nomor disimpan di memori agar test otomatis dapat membaca OTP.
 * Validasi env menolak adapter ini di production.
 */
export class MockMessageSender implements MessageSender {
  private readonly logger = new Logger('WhatsAppMock');
  readonly sent: { to: string; template: string; params: Record<string, string>; at: Date }[] = [];
  constructor(private readonly printToLog: boolean) {}
  async send(to: string, template: string, params: Record<string, string>): Promise<void> {
    this.sent.push({ to, template, params, at: new Date() });
    if (this.sent.length > 500) this.sent.shift();
    if (this.printToLog) {
      const masked = `${to.slice(0, 5)}****${to.slice(-3)}`;
      this.logger.log(`[MOCK WA] ke ${masked} template=${template} ${template.startsWith('OTP') ? `kode=${params.code}` : ''}`);
    }
  }
  lastTo(to: string, templatePrefix = ''): { template: string; params: Record<string, string> } | undefined {
    return [...this.sent].reverse().find((m) => m.to === to && m.template.startsWith(templatePrefix));
  }
}
