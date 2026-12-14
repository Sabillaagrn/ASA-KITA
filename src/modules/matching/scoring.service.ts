import { Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import type { Db, Tx } from '../../database/database.service';
import type { SnapshotReason } from '../../database/db.types';
import { DAY } from '../../infrastructure/clock/clock';
import { ActiveConfig, BusinessConfigService } from '../platform/business-config.service';
import { ALGORITHM_VERSION, ScoreInput, ScoreResult, computeScore } from './scoring';

export interface SnapshotOut {
  snapshotId: string;
  inputs: ScoreInput;
  result: ScoreResult;
  configVersionId: string;
  configVersion: number;
}

/** Membentuk input skor dari DB dan menyimpan snapshot immutable (score_snapshots). */
@Injectable()
export class ScoringService {
  constructor(private readonly config: BusinessConfigService) {}

  async n90(db: Db | Tx, organizationId: string, t: Date, windowDays: number): Promise<number> {
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM shipments s
      JOIN matches m ON m.id = s.match_id JOIN aid_requests r ON r.id = m.aid_request_id
      WHERE r.organization_id = ${organizationId} AND s.status = 'SELESAI'
        AND s.completed_at >= ${new Date(t.getTime() - windowDays * DAY)} AND s.completed_at < ${t}`.execute(db);
    return rows[0].n;
  }

  async inputsFor(db: Db | Tx, aidRequestId: string, t: Date, cfg: ActiveConfig): Promise<ScoreInput> {
    const r = await db
      .selectFrom('aid_requests')
      .select(['organization_id', 'urgency', 'urgency_verified', 'beneficiaries', 'vulnerable_count', 'vulnerable_count_verified', 'first_verified_at'])
      .where('id', '=', aidRequestId)
      .executeTakeFirstOrThrow();
    return {
      urgency: r.urgency_verified ?? r.urgency,
      beneficiaries: r.beneficiaries,
      vulnerable: r.vulnerable_count_verified ?? r.vulnerable_count,
      firstVerifiedAt: (r.first_verified_at ?? t).toISOString(),
      n90: await this.n90(db, r.organization_id, t, cfg.params.pWindowDays),
    };
  }

  async snapshot(tx: Tx, aidRequestId: string, reason: SnapshotReason, t: Date, cfg?: ActiveConfig): Promise<SnapshotOut> {
    const c = cfg ?? (await this.config.active(tx));
    const inputs = await this.inputsFor(tx, aidRequestId, t, c);
    const result = computeScore(inputs, c.params, t);
    const row = await tx
      .insertInto('score_snapshots')
      .values({
        aid_request_id: aidRequestId,
        evaluated_at: t,
        config_version_id: c.id,
        algorithm_version: ALGORITHM_VERSION,
        inputs: JSON.stringify(inputs),
        u: result.u,
        k: result.k,
        l: result.l,
        p: result.p,
        s_exact: result.sExact,
        s_stored: result.sStored,
        created_reason: reason,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return { snapshotId: row.id, inputs, result, configVersionId: c.id, configVersion: c.version };
  }
}
