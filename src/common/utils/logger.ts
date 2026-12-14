import { LoggerService } from '@nestjs/common';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 } as const;
type Level = keyof typeof LEVELS;
const PII_KEYS = /(phone|password|otp|code|token|email|address|ktp|nik|secret|authorization|cookie)/i;

/** Redaksi otomatis: kunci yang berpotensi PII/rahasia diganti "[redacted]" (TD-28). */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = PII_KEYS.test(k) ? '[redacted]' : redact(v, depth + 1);
  }
  return out;
}

/** Logger JSON satu baris per event; aman untuk agregasi log. */
export class JsonLogger implements LoggerService {
  constructor(private readonly minLevel: Level = 'info') {}
  private write(level: Level, message: unknown, context?: string, extra?: Record<string, unknown>): void {
    if (LEVELS[level] < LEVELS[this.minLevel]) return;
    const line = JSON.stringify({ t: new Date().toISOString(), level, context, msg: typeof message === 'string' ? message : redact(message), ...extra });
    if (level === 'error' || level === 'warn') process.stderr.write(`${line}\n`);
    else process.stdout.write(`${line}\n`);
  }
  log(message: unknown, context?: string): void {
    this.write('info', message, context);
  }
  error(message: unknown, trace?: string, context?: string): void {
    this.write('error', message, context, trace ? { trace: trace.split('\n').slice(0, 6).join(' | ') } : undefined);
  }
  warn(message: unknown, context?: string): void {
    this.write('warn', message, context);
  }
  debug(message: unknown, context?: string): void {
    this.write('debug', message, context);
  }
  verbose(message: unknown, context?: string): void {
    this.write('debug', message, context);
  }
  request(fields: Record<string, unknown>): void {
    this.write('info', 'http', 'HTTP', fields);
  }
}
