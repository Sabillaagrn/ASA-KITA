import { Injectable } from '@nestjs/common';
import type { Db } from '../../database/database.service';

export interface BusinessParams {
  weights: { U: string; K: string; L: string; P: string };
  urgencyValues: { MENDESAK: number; MINGGU_INI: number; REGULER: number };
  lFullDays: number;
  pStep: number;
  pWindowDays: number;
  radiusKm: { BARANG: string; MAKANAN: string };
  foodMinHoursAtMatch: number;
  foodMinHoursAtRegistration: number;
  quotaActiveRequests: number;
  rejectCooldownDays: number;
  biasRejectThreshold: number;
  candidateRunValidityMinutes: number;
  timeouts: {
    TO01_matchResponseGoodsHours: number;
    TO02_matchResponseFoodMaxHours: number;
    TO03_quoteGoodsHours: number;
    TO04_quoteFoodHours: number;
    TO05_detailsGoodsHours: number;
    TO05_detailsFoodHours: number;
    TO06_receiptReminderHours: number;
    TO06_receiptEscalationHours: number;
    TO07_verificationSlaHours: number;
    TO08_appealSlaHours: number;
    TO09_accountDeletionHours: number;
    TO10_otpMinutes: number;
    TO11_inviteDays: number;
    TO12_fileUrlMinutes: number;
  };
  retention: {
    ktpDaysAfterFinalDecision: number;
    orgDocsDaysAfterInactive: number;
    proofPhotosDaysAfterShipmentEnd: number;
    changeHistoryDays: number;
    auditLogYears: number;
    notificationsDaysAfterRead: number;
  };
  appealWindowDays: number;
  publicMetricsMinCell: number;
}

export interface ActiveConfig {
  id: string;
  version: number;
  params: BusinessParams;
  assumptions: string[];
}

/** Konfigurasi bisnis berversi (FR-060). Dibaca dari DB setiap kali (tanpa cache) agar aktivasi langsung berlaku. */
@Injectable()
export class BusinessConfigService {
  async active(db: Db): Promise<ActiveConfig> {
    const row = await db
      .selectFrom('config_versions')
      .select(['id', 'version', 'params', 'assumptions'])
      .where('is_active', '=', true)
      .executeTakeFirstOrThrow();
    return { id: row.id, version: row.version, params: row.params as unknown as BusinessParams, assumptions: row.assumptions as unknown as string[] };
  }

  async byId(db: Db, id: string): Promise<ActiveConfig> {
    const row = await db.selectFrom('config_versions').select(['id', 'version', 'params', 'assumptions']).where('id', '=', id).executeTakeFirstOrThrow();
    return { id: row.id, version: row.version, params: row.params as unknown as BusinessParams, assumptions: row.assumptions as unknown as string[] };
  }
}
