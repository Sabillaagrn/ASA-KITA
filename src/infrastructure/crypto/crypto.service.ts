import { Inject, Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { ENV, Env } from '../../config/env';

/**
 * Kriptografi aplikasi.
 * - encrypt/decrypt: AES-256-GCM untuk kolom PII (_enc). Format: v1 | iv(12) | tag(16) | ciphertext.
 * - hmac: blind index No. WA, hash OTP & token.
 * - Envelope encryption berkas sensitif: DEK acak per berkas, DEK dibungkus KEK.
 *   CATATAN: KEK di development = ENCRYPTION_KEY dari env. Production wajib KMS (TD-08, menunggu PD-05).
 */
@Injectable()
export class CryptoService {
  private readonly dataKey: Buffer;
  private readonly hmacKey: Buffer;
  private readonly sessionKey: Buffer;

  constructor(@Inject(ENV) env: Env) {
    this.dataKey = Buffer.from(env.ENCRYPTION_KEY, 'hex');
    this.hmacKey = Buffer.from(env.HMAC_KEY, 'hex');
    this.sessionKey = Buffer.from(env.SESSION_SECRET, 'hex');
  }

  encrypt(plain: string | Buffer, key: Buffer = this.dataKey): Buffer {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const data = Buffer.concat([cipher.update(typeof plain === 'string' ? Buffer.from(plain, 'utf8') : plain), cipher.final()]);
    return Buffer.concat([Buffer.from([1]), iv, cipher.getAuthTag(), data]);
  }

  decryptToBuffer(blob: Buffer, key: Buffer = this.dataKey): Buffer {
    if (blob[0] !== 1) throw new Error('Format ciphertext tidak dikenal');
    const iv = blob.subarray(1, 13);
    const tag = blob.subarray(13, 29);
    const data = blob.subarray(29);
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]);
  }

  decrypt(blob: Buffer | null | undefined): string | null {
    if (!blob) return null;
    return this.decryptToBuffer(blob).toString('utf8');
  }

  hmac(value: string, purpose = 'phone'): Buffer {
    return createHmac('sha256', this.hmacKey).update(`${purpose}:${value}`).digest();
  }

  sessionHmac(value: string): Buffer {
    return createHmac('sha256', this.sessionKey).update(value).digest();
  }

  sha256(value: string | Buffer): Buffer {
    return createHash('sha256').update(value).digest();
  }

  randomToken(bytes = 32): string {
    return randomBytes(bytes).toString('base64url');
  }

  otpCode(digits: number): string {
    return String(randomInt(0, 10 ** digits)).padStart(digits, '0');
  }

  safeEqual(a: Buffer, b: Buffer): boolean {
    return a.length === b.length && timingSafeEqual(a, b);
  }

  /** Envelope: kembalikan ciphertext berkas + DEK terbungkus. */
  sealFile(content: Buffer): { ciphertext: Buffer; wrappedDek: Buffer } {
    const dek = randomBytes(32);
    const ciphertext = this.encrypt(content, dek);
    const wrappedDek = this.encrypt(dek, this.dataKey);
    return { ciphertext, wrappedDek };
  }

  openFile(ciphertext: Buffer, wrappedDek: Buffer): Buffer {
    const dek = this.decryptToBuffer(wrappedDek, this.dataKey);
    return this.decryptToBuffer(ciphertext, dek);
  }

  /** Token bertanda tangan (HMAC) untuk URL sementara. */
  signPayload(payload: object): string {
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = createHmac('sha256', this.sessionKey).update(body).digest('base64url');
    return `${body}.${sig}`;
  }

  verifyPayload<T>(token: string): T | null {
    const [body, sig] = token.split('.');
    if (!body || !sig) return null;
    const expected = createHmac('sha256', this.sessionKey).update(body).digest('base64url');
    if (!this.safeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    try {
      return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T;
    } catch {
      return null;
    }
  }
}

/** Normalisasi No. WA Indonesia ke E.164 (+62…). Mengembalikan null bila tidak valid. */
export function normalizePhone(input: string): string | null {
  const digits = input.replace(/[\s\-().]/g, '');
  let n = digits;
  if (n.startsWith('+')) n = n.slice(1);
  if (n.startsWith('0')) n = `62${n.slice(1)}`;
  if (!/^62[1-9]\d{7,12}$/.test(n)) return null;
  return `+${n}`;
}

export function maskPhone(e164: string | null): string | null {
  if (!e164) return null;
  return `${e164.slice(0, 5)}****${e164.slice(-3)}`;
}
