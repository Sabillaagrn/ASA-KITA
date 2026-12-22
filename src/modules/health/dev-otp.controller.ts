import { Controller, Get, Inject } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ApiDoc } from '../../common/decorators/api-doc.decorator';
import { Public } from '../../common/decorators/auth.decorator';
import { AppError } from '../../common/errors/app-error';
import { ENV, Env } from '../../config/env';
import { MESSAGE_SENDER, MessageSender, MockMessageSender } from '../../infrastructure/whatsapp/message-sender';

/**
 * Kotak masuk WhatsApp simulasi supaya FE bisa menampilkan kode OTP tanpa membuka terminal.
 * Aktif di NODE_ENV=development, atau di staging bila DEMO_OTP_INBOX=true (uji coba publik
 * dengan data contoh). Selalu 404 di production atau bila pengirim bukan adapter mock.
 */
export function otpOutboxEnabled(env: Pick<Env, 'NODE_ENV' | 'DEMO_OTP_INBOX'>): boolean {
  if (env.NODE_ENV === 'production') return false;
  return env.NODE_ENV === 'development' || env.DEMO_OTP_INBOX;
}

@ApiTags('00 Health')
@Controller('dev')
export class DevOtpController {
  constructor(
    @Inject(MESSAGE_SENDER) private readonly sender: MessageSender,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Get('otp-outbox')
  @Public()
  @ApiDoc({ summary: '[DEV] 5 pesan OTP terakhir dari pengirim WA mock', access: 'publik (development, atau staging dengan DEMO_OTP_INBOX=true)', example: [{ to: '+6281****101', template: 'OTP_REGISTRASI', code: '123456', at: '2026-12-15T06:00:00.000Z' }], errors: ['NOT_FOUND'] })
  outbox() {
    if (!otpOutboxEnabled(this.env) || !(this.sender instanceof MockMessageSender)) {
      throw new AppError('NOT_FOUND', 'Tidak tersedia.');
    }
    return [...this.sender.sent]
      .filter((m) => m.template.startsWith('OTP') || m.template === 'UNDANGAN_CP')
      .slice(-5)
      .reverse()
      .map((m) => ({
        to: `${m.to.slice(0, 5)}****${m.to.slice(-3)}`,
        template: m.template,
        code: m.params.code,
        // Undangan CP: kirim path saja (/undangan/<token>) agar FE membukanya di origin-nya sendiri.
        link: typeof m.params.link === 'string' ? new URL(String(m.params.link)).pathname : undefined,
        organization: m.params.organization,
        at: m.at,
      }));
  }
}
