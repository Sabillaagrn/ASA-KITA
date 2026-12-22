import { loadEnv } from '../../src/config/env';
import { otpOutboxEnabled } from '../../src/modules/health/dev-otp.controller';

const base = { DATABASE_PASSWORD: 'x', SESSION_SECRET: 'a'.repeat(64), ENCRYPTION_KEY: 'b'.repeat(64), HMAC_KEY: 'c'.repeat(64) };

describe('kotak masuk OTP simulasi', () => {
  it('aktif di development tanpa flag', () => {
    expect(otpOutboxEnabled({ NODE_ENV: 'development', DEMO_OTP_INBOX: false })).toBe(true);
  });

  it('staging hanya aktif bila DEMO_OTP_INBOX=true', () => {
    expect(otpOutboxEnabled({ NODE_ENV: 'staging', DEMO_OTP_INBOX: false })).toBe(false);
    expect(otpOutboxEnabled(loadEnv({ ...base, NODE_ENV: 'staging', DEMO_OTP_INBOX: 'true' }))).toBe(true);
  });

  it('production selalu mati, dan env production menolak flag ini', () => {
    expect(otpOutboxEnabled({ NODE_ENV: 'production', DEMO_OTP_INBOX: true })).toBe(false);
    expect(() => loadEnv({ ...base, NODE_ENV: 'production', COOKIE_SECURE: 'true', DEMO_OTP_INBOX: 'true' })).toThrow(/DEMO_OTP_INBOX/);
  });
});
