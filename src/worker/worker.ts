import type { INestApplicationContext } from '@nestjs/common';
import type { Env } from '../config/env';

/** Diisi pada Fase 7 (job terjadwal pg-boss). */
export async function startWorker(_app: INestApplicationContext, _env: Env): Promise<void> {
  return;
}
