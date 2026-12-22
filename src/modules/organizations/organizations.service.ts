import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { ENV, Env } from '../../config/env';
import { AppError, notFound } from '../../common/errors/app-error';
import type { Actor } from '../../common/request-context';
import { assertNoConflict, assertVersion } from '../../common/utils/guards';
import { DatabaseService, Db, Tx } from '../../database/database.service';
import type { CpPermission } from '../../database/db.types';
import { Clock, DAY, MINUTE, addMs } from '../../infrastructure/clock/clock';
import { CryptoService, normalizePhone } from '../../infrastructure/crypto/crypto.service';
import { AuditService, SYSTEM_ACTOR, auditActorOf } from '../audit/audit.service';
import { BusinessConfigService } from '../platform/business-config.service';
import { OutboxService } from '../platform/outbox.service';
import { TransitionsService } from '../platform/transitions.service';
import { MatchCancellationService } from '../domain/match-cancellation.service';
import type { CreateOrganizationDto, UpdateOrganizationDto } from './organizations.dto';
import { MESSAGE_SENDER, MessageSender } from '../../infrastructure/whatsapp/message-sender';

const STOP_WORDS = /\b(yayasan|masjid|musala|musholla|panti|posko|komunitas|rt|rw|lembaga|dapur|umum|al|an|ar|as|the)\b/g;
export function normalizeName(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(STOP_WORDS, ' ').replace(/\s+/g, ' ').trim();
}
export function normalizeAddress(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\b(jalan|jl|no|nomor)\b/g, ' ').replace(/\s+/g, ' ').trim();
}
const CORE_FIELDS = ['name', 'categoryCode', 'addressLine', 'districtId', 'lat', 'lng'] as const;

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly crypto: CryptoService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly transitions: TransitionsService,
    private readonly outbox: OutboxService,
    private readonly config: BusinessConfigService,
    private readonly matchCancel: MatchCancellationService,
    @Inject(MESSAGE_SENDER) private readonly sender: MessageSender,
    @Inject(ENV) private readonly env: Env,
  ) {}

  get db(): Db {
    return this.database.db;
  }

  private inPilot(lat: number, lng: number): boolean {
    const [minLat, minLng, maxLat, maxLng] = this.env.PILOT_BBOX.split(',').map(Number);
    return lat >= minLat && lat <= maxLat && lng >= minLng && lng <= maxLng;
  }

  private async assertRefs(categoryCode?: string, categoryOther?: string | null, districtId?: string): Promise<void> {
    if (categoryCode) {
      const c = await this.db.selectFrom('org_categories').select('code').where('code', '=', categoryCode).where('active', '=', true).executeTakeFirst();
      if (!c) throw new AppError('VALIDATION_ERROR', undefined, [{ field: 'categoryCode', message: 'kategori tidak dikenal' }]);
      if (categoryCode === 'LAINNYA' && !categoryOther) throw new AppError('VALIDATION_ERROR', undefined, [{ field: 'categoryOther', message: 'wajib bila LAINNYA' }]);
    }
    if (districtId) {
      const d = await this.db.selectFrom('districts').select('id').where('id', '=', districtId).executeTakeFirst();
      if (!d) throw new AppError('VALIDATION_ERROR', undefined, [{ field: 'districtId', message: 'kecamatan tidak dikenal' }]);
    }
  }

  /** FR-089: deteksi kandidat duplikat (nama mirip pg_trgm ≥ 0,85 di kecamatan sama; alamat sama). */
  private async detectDuplicates(tx: Tx, orgId: string): Promise<void> {
    await sql`
      INSERT INTO org_duplicate_candidates (organization_id, other_organization_id, reason, similarity)
      SELECT o.id, x.id, 'NAMA_MIRIP', round(similarity(o.name_normalized, x.name_normalized)::numeric, 2)
      FROM organizations o JOIN organizations x ON x.id <> o.id AND x.district_id = o.district_id AND x.status <> 'NONAKTIF'
      WHERE o.id = ${orgId} AND similarity(o.name_normalized, x.name_normalized) >= 0.85
      ON CONFLICT DO NOTHING`.execute(tx);
    await sql`
      INSERT INTO org_duplicate_candidates (organization_id, other_organization_id, reason)
      SELECT o.id, x.id, 'ALAMAT_SAMA' FROM organizations o JOIN organizations x ON x.id <> o.id AND x.address_normalized = o.address_normalized AND x.status <> 'NONAKTIF'
      WHERE o.id = ${orgId}
      ON CONFLICT DO NOTHING`.execute(tx);
  }

  async create(actor: Actor, dto: CreateOrganizationDto, requestId: string) {
    if (actor.accountType === 'ADMIN') throw new AppError('FORBIDDEN', 'Akun Admin tidak dapat menjadi CP (BR-29).');
    if (actor.membership) throw new AppError('ALREADY_CP');
    await this.assertRefs(dto.categoryCode, dto.categoryOther, dto.districtId);
    if (!this.inPilot(dto.lat, dto.lng)) throw new AppError('VALIDATION_ERROR', 'Lokasi di luar wilayah uji coba.', [{ field: 'lat', message: 'di luar wilayah uji coba' }]);
    return this.database.transaction(async (tx) => {
      const org = await tx
        .insertInto('organizations')
        .values({
          name: dto.name.trim(),
          name_normalized: normalizeName(dto.name),
          category_code: dto.categoryCode,
          category_other: dto.categoryOther ?? null,
          address_line: dto.addressLine.trim(),
          address_normalized: normalizeAddress(dto.addressLine),
          district_id: dto.districtId,
          lat: dto.lat.toFixed(6),
          lng: dto.lng.toFixed(6),
          description: dto.description,
          public_name_consent: dto.publicNameConsent ?? false,
        })
        .returning(['id', 'status', 'version'])
        .executeTakeFirstOrThrow();
      // Pendaftar = CP Utama. Status DIUNDANG dipakai untuk "berkas belum dikirim" sampai T-ORG-02/T-CP-03.
      const m = await tx
        .insertInto('cp_memberships')
        .values({ organization_id: org.id, account_id: actor.accountId, role: 'PRIMARY', status: 'DIUNDANG', position_title: dto.positionTitle ?? null })
        .returning('id')
        .executeTakeFirstOrThrow();
      await this.transitions.record(tx, { objectType: 'ORGANIZATION', objectId: org.id, from: null, to: 'DRAF', code: 'T-ORG-01', action: 'ORG_REGISTERED', actor: { accountId: actor.accountId, role: 'CP_UTAMA' }, requestId });
      await this.detectDuplicates(tx, org.id);
      await tx.updateTable('sessions').set({ active_role: 'CP', active_membership_id: m.id }).where('id', '=', actor.sessionId).execute();
      return { organizationId: org.id, membershipId: m.id, status: org.status, version: org.version };
    });
  }

  async current(actor: Actor) {
    const m = actor.membership!;
    const o = await this.db
      .selectFrom('organizations')
      .innerJoin('districts', 'districts.id', 'organizations.district_id')
      .innerJoin('org_categories', 'org_categories.code', 'organizations.category_code')
      .selectAll('organizations')
      .select(['districts.name as district_name', 'org_categories.label as category_label'])
      .where('organizations.id', '=', m.organizationId)
      .executeTakeFirstOrThrow();
    const members = await this.db
      .selectFrom('cp_memberships')
      .leftJoin('accounts', 'accounts.id', 'cp_memberships.account_id')
      .select(['cp_memberships.id', 'cp_memberships.role', 'cp_memberships.status', 'cp_memberships.position_title', 'cp_memberships.invite_expires_at', 'cp_memberships.version', 'accounts.name', 'accounts.phone_enc', 'cp_memberships.account_id'])
      .where('cp_memberships.organization_id', '=', m.organizationId)
      .where('cp_memberships.status', '<>', 'NONAKTIF')
      .orderBy('cp_memberships.created_at')
      .execute();
    const perms = await this.db.selectFrom('cp_permissions').select(['membership_id', 'permission']).where('membership_id', 'in', members.length ? members.map((x) => x.id) : ['00000000-0000-0000-0000-000000000000']).execute();
    const activeRequests = await this.db.selectFrom('aid_requests').select(sql<number>`count(*)::int`.as('n')).where('organization_id', '=', m.organizationId).where('status', 'in', ['DIAJUKAN', 'PERLU_REVISI', 'TERVERIFIKASI', 'DALAM_PROSES']).executeTakeFirstOrThrow();
    const cfg = await this.config.active(this.db);
    const files = await this.db.selectFrom('files').select(['id', 'kind', 'content_type', 'created_at']).where('subject_type', '=', 'ORGANISASI').where('subject_id', '=', m.organizationId).where('kind', '=', 'DOK_ORGANISASI').where('status', '=', 'AKTIF').execute();
    const lastDecision = await this.db.selectFrom('verification_decisions').select(['decision', 'reason_code', 'decided_at']).where('subject_type', '=', 'ORGANISASI').where('subject_id', '=', m.organizationId).orderBy('decided_at', 'desc').executeTakeFirst();
    const viewerIsPrimary = m.role === 'PRIMARY';
    return {
      id: o.id,
      name: o.name,
      category: { code: o.category_code, label: o.category_label, other: o.category_other },
      addressLine: o.address_line,
      district: { id: o.district_id, name: o.district_name },
      lat: o.lat,
      lng: o.lng,
      description: o.description,
      status: o.status,
      publicNameConsent: o.public_name_consent,
      verifiedAt: o.verified_at,
      version: o.version,
      quota: { active: activeRequests.n, limit: cfg.params.quotaActiveRequests },
      documents: files.map((f) => ({ id: f.id, kind: f.kind, contentType: f.content_type, uploadedAt: f.created_at })),
      lastDecision: lastDecision ? { decision: lastDecision.decision, reasonCode: lastDecision.reason_code, decidedAt: lastDecision.decided_at } : null,
      myMembership: { id: m.id, role: m.role, status: m.status, permissions: m.role === 'PRIMARY' ? ['KELOLA_PENGAJUAN', 'KELOLA_PENERIMAAN', 'SETUJUI_ONGKIR'] : m.permissions },
      members: members.map((x) => ({
        membershipId: x.id,
        name: x.name ?? '(undangan belum diterima)',
        role: x.role,
        status: x.status,
        positionTitle: x.position_title,
        permissions: x.role === 'PRIMARY' ? ['KELOLA_PENGAJUAN', 'KELOLA_PENERIMAAN', 'SETUJUI_ONGKIR'] : perms.filter((p) => p.membership_id === x.id).map((p) => p.permission),
        // TD-25: No. WA CP lain hanya terlihat oleh CP Utama.
        whatsapp: viewerIsPrimary || x.account_id === actor.accountId ? this.crypto.decrypt(x.phone_enc) : null,
        inviteExpiresAt: x.invite_expires_at,
        version: x.version,
      })),
    };
  }

  async update(actor: Actor, dto: UpdateOrganizationDto, requestId: string) {
    await this.assertRefs(dto.categoryCode, dto.categoryOther, dto.districtId);
    if ((dto.lat !== undefined || dto.lng !== undefined) && !this.inPilot(dto.lat ?? -999, dto.lng ?? -999)) {
      throw new AppError('VALIDATION_ERROR', 'Lokasi di luar wilayah uji coba (kirim lat dan lng bersama).');
    }
    return this.database.transaction(async (tx) => {
      const o = await tx.selectFrom('organizations').selectAll().where('id', '=', actor.membership!.organizationId).forUpdate().executeTakeFirstOrThrow();
      assertVersion(o.version, dto.version);
      if (['NONAKTIF', 'DITOLAK', 'DITANGGUHKAN', 'MENUNGGU_VERIFIKASI'].includes(o.status)) {
        throw new AppError('TRANSITION_NOT_ALLOWED', 'Data organisasi tidak dapat diubah pada status ini.', { currentStatus: o.status, transition: 'UPDATE' });
      }
      const map: Record<string, [string, unknown, unknown]> = {
        name: ['name', o.name, dto.name],
        categoryCode: ['category_code', o.category_code, dto.categoryCode],
        categoryOther: ['category_other', o.category_other, dto.categoryOther],
        addressLine: ['address_line', o.address_line, dto.addressLine],
        districtId: ['district_id', o.district_id, dto.districtId],
        lat: ['lat', o.lat, dto.lat !== undefined ? dto.lat.toFixed(6) : undefined],
        lng: ['lng', o.lng, dto.lng !== undefined ? dto.lng.toFixed(6) : undefined],
        description: ['description', o.description, dto.description],
        publicNameConsent: ['public_name_consent', o.public_name_consent, dto.publicNameConsent],
      };
      const set: Record<string, unknown> = {};
      const changes: { field: string; old: unknown; new: unknown }[] = [];
      for (const [k, [col, oldV, newV]] of Object.entries(map)) {
        if (newV !== undefined && String(newV) !== String(oldV)) {
          set[col] = newV;
          changes.push({ field: k, old: oldV, new: newV });
        }
      }
      if (!changes.length) return { id: o.id, status: o.status, version: o.version, reverificationRequired: false };
      if (set.name) set.name_normalized = normalizeName(String(set.name));
      if (set.address_line) set.address_normalized = normalizeAddress(String(set.address_line));
      const coreChanged = changes.some((c) => (CORE_FIELDS as readonly string[]).includes(c.field));
      const addressChanged = changes.some((c) => ['addressLine', 'lat', 'lng', 'districtId'].includes(c.field));
      if (addressChanged) {
        const active = await tx
          .selectFrom('shipments')
          .innerJoin('matches', 'matches.id', 'shipments.match_id')
          .innerJoin('aid_requests', 'aid_requests.id', 'matches.aid_request_id')
          .select('shipments.id')
          .where('aid_requests.organization_id', '=', o.id)
          .where('shipments.status', 'not in', ['SELESAI', 'GAGAL', 'DIBATALKAN'])
          .limit(1)
          .execute();
        if (active.length) throw new AppError('ADDRESS_LOCKED_ACTIVE_SHIPMENT');
      }
      let newStatus = o.status;
      if (o.status === 'TERVERIFIKASI' && coreChanged) newStatus = 'MENUNGGU_VERIFIKASI';
      await tx.updateTable('organizations').set({ ...set, status: newStatus, version: sql`version + 1` }).where('id', '=', o.id).execute();
      await this.audit.record(tx, { actor: auditActorOf(actor), action: 'ORG_UPDATED', objectType: 'ORGANIZATION', objectId: o.id, requestId, change: { fieldChanges: changes } });
      if (newStatus !== o.status) {
        await this.transitions.record(tx, { objectType: 'ORGANIZATION', objectId: o.id, from: o.status, to: newStatus, code: 'T-ORG-07', action: 'ORG_REVERIFICATION_REQUIRED', actor: auditActorOf(actor), requestId });
        // FR-122/BR-30: matching yang belum disetujui Donatur dibatalkan.
        await this.matchCancel.cancelPendingForOrganization(tx, o.id, 'DATA_BERUBAH', SYSTEM_ACTOR, requestId);
      }
      return { id: o.id, status: newStatus, version: o.version + 1, reverificationRequired: newStatus !== o.status };
    });
  }

  async submit(actor: Actor, requestId: string) {
    const m = actor.membership!;
    return this.database.transaction(async (tx) => {
      const o = await tx.selectFrom('organizations').selectAll().where('id', '=', m.organizationId).forUpdate().executeTakeFirstOrThrow();
      const mem = await tx.selectFrom('cp_memberships').selectAll().where('id', '=', m.id).forUpdate().executeTakeFirstOrThrow();
      if (!['DRAF', 'PERLU_REVISI'].includes(o.status)) throw new AppError('TRANSITION_NOT_ALLOWED', undefined, { currentStatus: o.status, transition: 'T-ORG-02' });
      const docs = await tx.selectFrom('files').select(['kind', 'subject_type', 'subject_id']).where('status', '=', 'AKTIF').where((eb) => eb.or([eb.and([eb('subject_type', '=', 'ORGANISASI'), eb('subject_id', '=', o.id)]), eb.and([eb('subject_type', '=', 'CP'), eb('subject_id', '=', mem.id)])])).execute();
      const missing: string[] = [];
      if (!docs.some((d) => d.kind === 'DOK_ORGANISASI')) missing.push('DOK_ORGANISASI (bukti FR-084)');
      const memberNeedsDocs = ['DIUNDANG', 'PERLU_REVISI'].includes(mem.status);
      if (memberNeedsDocs && !docs.some((d) => d.kind === 'KTP' && d.subject_type === 'CP')) missing.push('KTP CP Utama');
      if (memberNeedsDocs && !docs.some((d) => d.kind === 'SURAT_CP')) missing.push('SURAT_CP (surat penunjukan)');
      if (missing.length) throw new AppError('EVIDENCE_REQUIRED', undefined, { missing });
      await tx.updateTable('organizations').set({ status: 'MENUNGGU_VERIFIKASI', version: sql`version + 1` }).where('id', '=', o.id).execute();
      await this.transitions.record(tx, { objectType: 'ORGANIZATION', objectId: o.id, from: o.status, to: 'MENUNGGU_VERIFIKASI', code: 'T-ORG-02', action: 'ORG_SUBMITTED', actor: auditActorOf(actor), requestId });
      if (memberNeedsDocs) {
        await tx.updateTable('cp_memberships').set({ status: 'MENUNGGU_VERIFIKASI', version: sql`version + 1` }).where('id', '=', mem.id).execute();
        await this.transitions.record(tx, { objectType: 'CP_MEMBERSHIP', objectId: mem.id, personAccountId: actor.accountId, from: mem.status, to: 'MENUNGGU_VERIFIKASI', code: 'T-CP-03', action: 'CP_SUBMITTED', actor: auditActorOf(actor), requestId });
      }
      return { organizationId: o.id, status: 'MENUNGGU_VERIFIKASI', membershipStatus: memberNeedsDocs ? 'MENUNGGU_VERIFIKASI' : mem.status };
    });
  }

  // ------------------------------------------------------------------ CP
  async invite(actor: Actor, rawPhone: string, positionTitle: string | undefined, requestId: string) {
    const phone = normalizePhone(rawPhone);
    if (!phone) throw new AppError('VALIDATION_ERROR', undefined, [{ field: 'phone', message: 'No. WA tidak valid' }]);
    const phoneHmac = this.crypto.hmac(phone);
    const cfg = await this.config.active(this.db);
    const token = this.crypto.randomToken(24);
    return this.database.transaction(async (tx) => {
      const acc = await tx.selectFrom('accounts').select(['id', 'account_type']).where('phone_hmac', '=', phoneHmac).where('status', '<>', 'DIHAPUS').executeTakeFirst();
      if (acc?.account_type === 'ADMIN') throw new AppError('ALREADY_CP', 'Nomor tidak dapat diundang.');
      if (acc) {
        const active = await tx.selectFrom('cp_memberships').select('id').where('account_id', '=', acc.id).where('status', 'not in', ['NONAKTIF', 'DITOLAK']).executeTakeFirst();
        if (active) throw new AppError('ALREADY_CP', 'Nomor tersebut sudah menjadi CP aktif.');
      }
      const pending = await tx.selectFrom('cp_memberships').select('id').where('organization_id', '=', actor.membership!.organizationId).where('invited_phone_hmac', '=', phoneHmac).where('status', '=', 'DIUNDANG').executeTakeFirst();
      if (pending) throw new AppError('DUPLICATE', 'Undangan untuk nomor ini masih berlaku.');
      const expires = addMs(this.clock.now(), cfg.params.timeouts.TO11_inviteDays * DAY);
      const m = await tx
        .insertInto('cp_memberships')
        .values({ organization_id: actor.membership!.organizationId, invited_phone_hmac: phoneHmac, invite_token_hash: this.crypto.sha256(token), role: 'OPERATIONAL', status: 'DIUNDANG', position_title: positionTitle ?? null, invited_by: actor.membership!.id, invite_expires_at: expires })
        .returning('id')
        .executeTakeFirstOrThrow();
      await this.transitions.record(tx, { objectType: 'CP_MEMBERSHIP', objectId: m.id, from: null, to: 'DIUNDANG', code: 'T-CP-01', action: 'CP_INVITED', actor: auditActorOf(actor), requestId });
      const org = await tx.selectFrom('organizations').select('name').where('id', '=', actor.membership!.organizationId).executeTakeFirstOrThrow();
      await this.sender.send(phone, 'UNDANGAN_CP', { organization: org.name, link: `${this.env.PUBLIC_WEB_URL ?? this.env.APP_URL}/undangan/${token}`, token });
      return { membershipId: m.id, status: 'DIUNDANG', inviteExpiresAt: expires };
    });
  }

  async acceptInvitation(actor: Actor, token: string, requestId: string) {
    if (actor.accountType === 'ADMIN') throw new AppError('FORBIDDEN');
    return this.database.transaction(async (tx) => {
      const m = await tx.selectFrom('cp_memberships').selectAll().where('invite_token_hash', '=', this.crypto.sha256(token)).forUpdate().executeTakeFirst();
      if (!m || m.status !== 'DIUNDANG' || m.account_id) throw notFound('Undangan');
      if (m.invite_expires_at && m.invite_expires_at <= this.clock.now()) throw new AppError('INVITATION_EXPIRED');
      const acc = await tx.selectFrom('accounts').select('phone_hmac').where('id', '=', actor.accountId).executeTakeFirstOrThrow();
      if (!acc.phone_hmac || !m.invited_phone_hmac || !acc.phone_hmac.equals(m.invited_phone_hmac)) throw new AppError('FORBIDDEN', 'Undangan ini untuk No. WA lain.');
      if (actor.membership) throw new AppError('ALREADY_CP');
      await tx.updateTable('cp_memberships').set({ account_id: actor.accountId, invite_token_hash: null, version: sql`version + 1` }).where('id', '=', m.id).execute();
      await this.audit.record(tx, { actor: { accountId: actor.accountId, role: 'CP_OPERASIONAL' }, action: 'CP_INVITATION_ACCEPTED', objectType: 'CP_MEMBERSHIP', personAccountId: actor.accountId, requestId });
      await tx.updateTable('sessions').set({ active_role: 'CP', active_membership_id: m.id }).where('id', '=', actor.sessionId).execute();
      return { membershipId: m.id, organizationId: m.organization_id, status: m.status, next: 'Unggah KTP dan SURAT_CP (subjectType=CP), lalu POST /organizations/current/members/me/submit' };
    });
  }

  /** CP (diundang/perlu revisi) mengirim berkas untuk verifikasi (T-CP-03 / T-CP-05). */
  async submitMember(actor: Actor, requestId: string) {
    return this.database.transaction(async (tx) => {
      const m = await tx.selectFrom('cp_memberships').selectAll().where('id', '=', actor.membership!.id).forUpdate().executeTakeFirstOrThrow();
      if (!['DIUNDANG', 'PERLU_REVISI'].includes(m.status) || !m.account_id) throw new AppError('TRANSITION_NOT_ALLOWED', undefined, { currentStatus: m.status, transition: 'T-CP-03' });
      const docs = await tx.selectFrom('files').select('kind').where('subject_type', '=', 'CP').where('subject_id', '=', m.id).where('status', '=', 'AKTIF').execute();
      const missing = ['KTP', 'SURAT_CP'].filter((k) => !docs.some((d) => d.kind === k));
      if (missing.length) throw new AppError('EVIDENCE_REQUIRED', undefined, { missing });
      await tx.updateTable('cp_memberships').set({ status: 'MENUNGGU_VERIFIKASI', version: sql`version + 1` }).where('id', '=', m.id).execute();
      await this.transitions.record(tx, { objectType: 'CP_MEMBERSHIP', objectId: m.id, personAccountId: actor.accountId, from: m.status, to: 'MENUNGGU_VERIFIKASI', code: m.status === 'DIUNDANG' ? 'T-CP-03' : 'T-CP-05', action: 'CP_SUBMITTED', actor: auditActorOf(actor), requestId });
      return { membershipId: m.id, status: 'MENUNGGU_VERIFIKASI' };
    });
  }

  async setPermissions(actor: Actor, membershipId: string, permissions: CpPermission[], requestId: string) {
    return this.database.transaction(async (tx) => {
      const t = await tx.selectFrom('cp_memberships').selectAll().where('id', '=', membershipId).forUpdate().executeTakeFirst();
      if (!t || t.organization_id !== actor.membership!.organizationId || t.status === 'NONAKTIF') throw notFound('CP');
      if (t.role !== 'OPERATIONAL') throw new AppError('FORBIDDEN', 'Izin hanya untuk CP Operasional. Hak CP Utama tidak dapat didelegasikan.');
      const before = (await tx.selectFrom('cp_permissions').select('permission').where('membership_id', '=', t.id).execute()).map((p) => p.permission);
      await tx.deleteFrom('cp_permissions').where('membership_id', '=', t.id).execute();
      if (permissions.length) {
        await tx.insertInto('cp_permissions').values(permissions.map((p) => ({ membership_id: t.id, permission: p, granted_by: actor.membership!.id }))).execute();
      }
      await this.audit.record(tx, { actor: auditActorOf(actor), action: 'CP_PERMISSION_CHANGED', objectType: 'CP_MEMBERSHIP', personAccountId: t.account_id, objectId: t.id, requestId, change: { fieldChanges: [{ field: 'permissions', old: before, new: permissions }] } });
      // Sesi target dievaluasi ulang pada permintaan berikutnya (izin dibaca dari DB tiap request).
      return { membershipId: t.id, permissions };
    });
  }

  async deactivateMember(actor: Actor, membershipId: string, reasonCode: string, requestId: string) {
    const m = actor.membership!;
    const self = membershipId === m.id || membershipId === 'me';
    const targetId = membershipId === 'me' ? m.id : membershipId;
    if (!self && m.role !== 'PRIMARY') throw new AppError('PERMISSION_REQUIRED', 'Hanya CP Utama yang dapat menonaktifkan CP lain.');
    return this.database.transaction(async (tx) => {
      const t = await tx.selectFrom('cp_memberships').selectAll().where('id', '=', targetId).forUpdate().executeTakeFirst();
      if (!t || t.organization_id !== m.organizationId || t.status === 'NONAKTIF') throw notFound('CP');
      if (t.role === 'PRIMARY') throw new AppError('PRIMARY_CP_TRANSFER_REQUIRED');
      await tx.updateTable('cp_memberships').set({ status: 'NONAKTIF', invite_token_hash: null, version: sql`version + 1` }).where('id', '=', t.id).execute();
      await tx.deleteFrom('cp_permissions').where('membership_id', '=', t.id).execute();
      await this.transitions.record(tx, { objectType: 'CP_MEMBERSHIP', objectId: t.id, personAccountId: t.account_id, from: t.status, to: 'NONAKTIF', code: t.status === 'DIUNDANG' ? 'T-CP-02' : 'T-CP-07', action: 'CP_DEACTIVATED', actor: auditActorOf(actor), reasonCode, requestId });
      return { membershipId: t.id, status: 'NONAKTIF' };
    });
  }

  /** Alih CP Utama (FR-119): wajib step-up OTP CP Utama ≤ 15 menit (TD-18). */
  async transferPrimary(actor: Actor, targetMembershipId: string, requestId: string) {
    if (!actor.stepUpAt || this.clock.now().getTime() - actor.stepUpAt.getTime() > 15 * MINUTE) {
      throw new AppError('STEP_UP_REQUIRED', 'Alih CP Utama memerlukan OTP (POST /auth/step-up/request lalu /auth/step-up).');
    }
    return this.database.transaction(async (tx) => this.doTransfer(tx, actor.membership!.organizationId, targetMembershipId, auditActorOf(actor), requestId));
  }

  async adminMembers(orgId: string) {
    const o = await this.db.selectFrom('organizations').innerJoin('districts', 'districts.id', 'organizations.district_id').select(['organizations.id', 'organizations.name', 'organizations.status', 'districts.name as district']).where('organizations.id', '=', orgId).executeTakeFirst();
    if (!o) throw notFound('Organisasi');
    const members = await this.db
      .selectFrom('cp_memberships')
      .leftJoin('accounts', 'accounts.id', 'cp_memberships.account_id')
      .select(['cp_memberships.id', 'cp_memberships.role', 'cp_memberships.status', 'cp_memberships.position_title', 'accounts.name', 'accounts.status as account_status'])
      .where('cp_memberships.organization_id', '=', orgId)
      .where('cp_memberships.status', '<>', 'NONAKTIF')
      .orderBy('cp_memberships.created_at')
      .execute();
    return {
      id: o.id,
      name: o.name,
      status: o.status,
      districtName: o.district,
      members: members.map((m) => ({ membershipId: m.id, name: m.name ?? '(undangan belum diterima)', role: m.role, status: m.status, positionTitle: m.position_title, accountStatus: m.account_status })),
    };
  }

  async adminTransferPrimary(actor: Actor, orgId: string, targetMembershipId: string, reason: string, requestId: string) {
    return this.database.transaction(async (tx) => {
      await assertNoConflict(tx, actor.accountId, [{ type: 'ORGANISASI', id: orgId }]);
      const current = await tx.selectFrom('cp_memberships').select(['id', 'status']).where('organization_id', '=', orgId).where('role', '=', 'PRIMARY').where('status', 'not in', ['NONAKTIF']).executeTakeFirst();
      if (current && current.status !== 'DITOLAK') {
        const acc = await tx.selectFrom('cp_memberships').innerJoin('accounts', 'accounts.id', 'cp_memberships.account_id').select('accounts.status').where('cp_memberships.id', '=', current.id).executeTakeFirst();
        if (acc?.status === 'AKTIF') throw new AppError('TRANSITION_NOT_ALLOWED', 'CP Utama masih aktif; alih harus dilakukan CP Utama sendiri.');
      }
      return this.doTransfer(tx, orgId, targetMembershipId, auditActorOf(actor), requestId, reason);
    });
  }

  private async doTransfer(tx: Tx, orgId: string, targetId: string, actorRef: ReturnType<typeof auditActorOf>, requestId: string, reason?: string) {
    const target = await tx.selectFrom('cp_memberships').selectAll().where('id', '=', targetId).forUpdate().executeTakeFirst();
    if (!target || target.organization_id !== orgId) throw notFound('CP');
    if (target.role !== 'OPERATIONAL' || target.status !== 'TERVERIFIKASI') throw new AppError('BUSINESS_RULE_VIOLATION', 'Target harus CP Operasional TERVERIFIKASI di organisasi yang sama.');
    const old = await tx.selectFrom('cp_memberships').selectAll().where('organization_id', '=', orgId).where('role', '=', 'PRIMARY').where('status', 'not in', ['NONAKTIF']).forUpdate().executeTakeFirst();
    // Urutan penting untuk partial unique index "satu CP Utama": turunkan yang lama dulu.
    if (old) await tx.updateTable('cp_memberships').set({ role: 'OPERATIONAL', version: sql`version + 1` }).where('id', '=', old.id).execute();
    await tx.deleteFrom('cp_permissions').where('membership_id', '=', target.id).execute();
    await tx.updateTable('cp_memberships').set({ role: 'PRIMARY', version: sql`version + 1` }).where('id', '=', target.id).execute();
    await this.audit.record(tx, { actor: actorRef, action: 'CP_PRIMARY_TRANSFERRED', objectType: 'ORGANIZATION', objectId: orgId, requestId, change: reason ? { freeText: { reason } } : undefined });
    return { organizationId: orgId, newPrimaryMembershipId: target.id, previousPrimaryMembershipId: old?.id ?? null };
  }

  async deactivateOrganization(actor: Actor, reasonCode: string, requestId: string) {
    return this.database.transaction(async (tx) => {
      const o = await tx.selectFrom('organizations').selectAll().where('id', '=', actor.membership!.organizationId).forUpdate().executeTakeFirstOrThrow();
      if (o.status === 'NONAKTIF') throw new AppError('TRANSITION_NOT_ALLOWED', undefined, { currentStatus: o.status, transition: 'T-ORG-09' });
      const busy = await tx.selectFrom('aid_requests').select('id').where('organization_id', '=', o.id).where('status', '=', 'DALAM_PROSES').limit(1).execute();
      if (busy.length) throw new AppError('ACTIVE_TRANSACTIONS', undefined, { blocking: ['PENGAJUAN_DALAM_PROSES'] });
      await tx.updateTable('aid_requests').set({ status: 'DIBATALKAN', cancel_reason_code: 'ORGANISASI_NONAKTIF', version: sql`version + 1` }).where('organization_id', '=', o.id).where('status', 'in', ['DIAJUKAN', 'PERLU_REVISI', 'TERVERIFIKASI']).execute();
      await tx.updateTable('organizations').set({ status: 'NONAKTIF', version: sql`version + 1` }).where('id', '=', o.id).execute();
      await this.transitions.record(tx, { objectType: 'ORGANIZATION', objectId: o.id, from: o.status, to: 'NONAKTIF', code: 'T-ORG-09', action: 'ORG_DEACTIVATED', actor: auditActorOf(actor), reasonCode, requestId });
      void this.outbox;
      return { organizationId: o.id, status: 'NONAKTIF' };
    });
  }
}
