import { Inject, Injectable } from '@nestjs/common';
import { ENV, Env } from '../../config/env';
import { AppError, notFound } from '../../common/errors/app-error';
import type { Actor } from '../../common/request-context';
import { DatabaseService, Db, Tx } from '../../database/database.service';
import type { FileKind, FileSensitivity, FileSubject } from '../../database/db.types';
import { Clock, MINUTE, addMs } from '../../infrastructure/clock/clock';
import { CryptoService } from '../../infrastructure/crypto/crypto.service';
import { sniffContentType, stripMetadata } from '../../infrastructure/storage/file-sanitizer';
import { OBJECT_STORAGE, ObjectStorage } from '../../infrastructure/storage/object-storage';
import { AuditService, auditActorOf } from '../audit/audit.service';
import { BusinessConfigService } from '../platform/business-config.service';
import type { UploadIntentDto, ViewUrlQuery } from './files.dto';

const SENSITIVITY: Record<string, FileSensitivity> = { KTP: 'TINGGI', SURAT_CP: 'TINGGI' };
const ALLOWED_SUBJECT: Record<string, FileSubject[]> = {
  KTP: ['DONATUR', 'CP'],
  SURAT_CP: ['CP'],
  DOK_ORGANISASI: ['ORGANISASI'],
  DOK_PENGAJUAN: ['ORGANISASI'],
  FOTO_HIBAH: ['DONATUR'],
  BUKTI_KIRIM: ['PENGIRIMAN'],
  BUKTI_TERIMA: ['PENGIRIMAN'],
};
const MAX_BYTES = 5 * 1024 * 1024;

interface BlobToken {
  f: string; // file id
  e: number; // exp epoch ms
  a: string; // accessor account id
}

/** Berkas & dokumen sensitif (M12, BR-26, FR-026, FR-072, FR-115). */
@Injectable()
export class FilesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly crypto: CryptoService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly config: BusinessConfigService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(ENV) private readonly env: Env,
  ) {}

  get db(): Db {
    return this.database.db;
  }

  /** Pastikan aktor berhak mengunggah untuk subjek tersebut. */
  private async assertUploadRight(actor: Actor, kind: FileKind, subjectType: FileSubject, subjectId: string): Promise<void> {
    if (!ALLOWED_SUBJECT[kind]?.includes(subjectType)) throw new AppError('VALIDATION_ERROR', `Jenis berkas ${kind} tidak sesuai subjek ${subjectType}.`);
    const m = actor.membership;
    switch (subjectType) {
      case 'DONATUR':
        if (actor.accountType !== 'USER' || subjectId !== actor.accountId) throw new AppError('FORBIDDEN');
        return;
      case 'CP':
        if (!m || m.id !== subjectId) throw new AppError('FORBIDDEN');
        return;
      case 'ORGANISASI':
        if (!m || m.organizationId !== subjectId) throw new AppError('FORBIDDEN');
        if (kind === 'DOK_ORGANISASI' && m.role !== 'PRIMARY') throw new AppError('PERMISSION_REQUIRED', 'Hanya CP Utama yang mengunggah dokumen organisasi.');
        if (kind === 'DOK_PENGAJUAN' && m.role !== 'PRIMARY' && !m.permissions.includes('KELOLA_PENGAJUAN')) throw new AppError('PERMISSION_REQUIRED');
        return;
      case 'PENGIRIMAN': {
        const s = await this.db
          .selectFrom('shipments')
          .innerJoin('matches', 'matches.id', 'shipments.match_id')
          .innerJoin('donations', 'donations.id', 'matches.donation_id')
          .innerJoin('aid_requests', 'aid_requests.id', 'matches.aid_request_id')
          .select(['shipments.method', 'donations.donor_account_id', 'aid_requests.organization_id'])
          .where('shipments.id', '=', subjectId)
          .executeTakeFirst();
        if (!s) throw notFound('Pengiriman');
        if (kind === 'BUKTI_KIRIM') {
          if (actor.accountType === 'ADMIN' && s.method === 'METODE_2') return;
          if (s.donor_account_id === actor.accountId) return;
        }
        if (kind === 'BUKTI_TERIMA' && m && m.organizationId === s.organization_id && (m.role === 'PRIMARY' || m.permissions.includes('KELOLA_PENERIMAAN'))) return;
        throw new AppError('FORBIDDEN');
      }
      default:
        throw new AppError('FORBIDDEN');
    }
  }

  async createIntent(actor: Actor, dto: UploadIntentDto) {
    await this.assertUploadRight(actor, dto.kind, dto.subjectType as FileSubject, dto.subjectId);
    const sensitivity = SENSITIVITY[dto.kind] ?? 'SEDANG';
    const row = await this.db
      .insertInto('files')
      .values({
        owner_account_id: actor.accountId,
        subject_type: dto.subjectType as FileSubject,
        subject_id: dto.subjectId,
        kind: dto.kind,
        sensitivity,
        content_type: dto.contentType,
        size_bytes: dto.sizeBytes,
        encryption: sensitivity === 'TINGGI' ? 'ENVELOPE' : 'SSE',
      })
      .returning(['id', 'status'])
      .executeTakeFirstOrThrow();
    return {
      fileId: row.id,
      status: row.status,
      sensitivity,
      uploadVia: 'API',
      uploadMethod: 'PUT',
      uploadUrl: `${this.env.APP_URL}/api/v1/files/${row.id}/content`,
      maxBytes: MAX_BYTES,
      expiresAt: addMs(this.clock.now(), 30 * MINUTE),
    };
  }

  async uploadContent(actor: Actor, fileId: string, body: unknown, requestId: string) {
    if (!Buffer.isBuffer(body) || body.length === 0) throw new AppError('VALIDATION_ERROR', 'Isi berkas kosong. Kirim biner dengan Content-Type image/jpeg, image/png, atau application/pdf.');
    if (body.length > MAX_BYTES) throw new AppError('PAYLOAD_TOO_LARGE');
    const sniffed = sniffContentType(body);
    if (!sniffed) throw new AppError('UNSUPPORTED_MEDIA_TYPE');
    return this.database.transaction(async (tx) => {
      const f = await tx.selectFrom('files').selectAll().where('id', '=', fileId).forUpdate().executeTakeFirst();
      if (!f || f.owner_account_id !== actor.accountId) throw notFound('Berkas');
      if (f.status !== 'MENUNGGU_UNGGAH') throw new AppError('TRANSITION_NOT_ALLOWED', 'Berkas sudah diunggah.', { currentStatus: f.status, transition: 'UPLOAD' });
      if (sniffed !== f.content_type) throw new AppError('UNSUPPORTED_MEDIA_TYPE', `Isi berkas (${sniffed}) tidak sesuai jenis yang diminta (${f.content_type}).`);
      if (['BUKTI_KIRIM', 'BUKTI_TERIMA', 'FOTO_HIBAH'].includes(f.kind) && sniffed === 'application/pdf') throw new AppError('UNSUPPORTED_MEDIA_TYPE', 'Foto harus JPEG atau PNG.');
      const clean = stripMetadata(body, sniffed);
      const key = `${f.kind.toLowerCase()}/${this.crypto.randomToken(18).replace(/[^A-Za-z0-9_-]/g, '')}`;
      let stored = clean;
      let wrapped: Buffer | null = null;
      if (f.encryption === 'ENVELOPE') {
        const sealed = this.crypto.sealFile(clean);
        stored = sealed.ciphertext;
        wrapped = sealed.wrappedDek;
      }
      await this.storage.put(key, stored, f.encryption === 'ENVELOPE' ? 'application/octet-stream' : sniffed);
      await tx
        .updateTable('files')
        .set({ storage_key: key, status: 'AKTIF', size_bytes: clean.length, sha256: this.crypto.sha256(clean), wrapped_dek: wrapped })
        .where('id', '=', f.id)
        .execute();
      await this.audit.record(tx, { actor: auditActorOf(actor), action: 'FILE_UPLOADED', objectType: 'FILE', objectId: f.id, reasonCode: f.kind, requestId });
      return { fileId: f.id, status: 'AKTIF', sizeBytes: clean.length, contentType: sniffed, metadataStripped: clean.length !== body.length };
    });
  }

  /** Hak baca: pemilik; Admin (TINGGI butuh AKSES_DOKUMEN + tujuan); CP organisasi penerima untuk bukti kirim/foto hibah terkait. */
  private async assertReadRight(actor: Actor, f: { owner_account_id: string; sensitivity: FileSensitivity; kind: FileKind; subject_type: FileSubject; subject_id: string; id: string }, q: ViewUrlQuery): Promise<string> {
    if (f.owner_account_id === actor.accountId) return 'PEMILIK';
    if (actor.accountType === 'ADMIN') {
      if (!q.purposeCode) throw new AppError('VALIDATION_ERROR', 'Admin wajib mengisi tujuan akses (purposeCode).', [{ field: 'purposeCode', message: 'wajib untuk Admin' }]);
      if (f.sensitivity === 'TINGGI') {
        if (!actor.admin?.permissions.includes('AKSES_DOKUMEN')) throw new AppError('PERMISSION_REQUIRED', undefined, { permission: 'AKSES_DOKUMEN' });
        if (!q.purposeText) throw new AppError('VALIDATION_ERROR', 'Tujuan akses (purposeText) wajib untuk dokumen sensitif.', [{ field: 'purposeText', message: 'wajib' }]);
      }
      return q.purposeCode;
    }
    const m = actor.membership;
    if (m && actor.activeRole === 'CP' && ['BUKTI_KIRIM', 'BUKTI_TERIMA'].includes(f.kind) && f.subject_type === 'PENGIRIMAN') {
      const s = await this.db
        .selectFrom('shipments')
        .innerJoin('matches', 'matches.id', 'shipments.match_id')
        .innerJoin('aid_requests', 'aid_requests.id', 'matches.aid_request_id')
        .select('aid_requests.organization_id')
        .where('shipments.id', '=', f.subject_id)
        .executeTakeFirst();
      if (s?.organization_id === m.organizationId) return 'PENGIRIMAN';
    }
    if (m && actor.activeRole === 'CP' && f.kind === 'DOK_ORGANISASI' && f.subject_id === m.organizationId) return 'PEMILIK';
    // Tidak berhak: 404 agar keberadaan berkas tidak bocor.
    throw notFound('Berkas');
  }

  async viewUrl(actor: Actor, fileId: string, q: ViewUrlQuery, requestId: string) {
    const f = await this.db.selectFrom('files').selectAll().where('id', '=', fileId).executeTakeFirst();
    if (!f || f.status !== 'AKTIF') throw notFound('Berkas');
    const purpose = await this.assertReadRight(actor, f, q);
    const cfg = await this.config.active(this.db);
    const exp = addMs(this.clock.now(), cfg.params.timeouts.TO12_fileUrlMinutes * MINUTE);
    const token = this.crypto.signPayload({ f: f.id, e: exp.getTime(), a: actor.accountId } satisfies BlobToken);
    await this.database.transaction(async (tx) => {
      await this.audit.record(tx, {
        actor: auditActorOf(actor),
        action: 'FILE_ACCESSED',
        objectType: 'FILE',
        objectId: f.id,
        reasonCode: purpose,
        requestId,
        change: q.purposeText ? { freeText: { purpose: q.purposeText }, subjectAccountIds: [f.owner_account_id] } : undefined,
      });
    });
    return { url: `${this.env.APP_URL}/api/v1/files/blob/${token}`, expiresAt: exp, contentType: f.content_type, watermarked: false };
  }

  /** Unduh isi berkas lewat URL sementara (5 menit). Dekripsi envelope dilakukan di server. */
  async readBlob(token: string): Promise<{ body: Buffer; contentType: string }> {
    const t = this.crypto.verifyPayload<BlobToken>(token);
    if (!t) throw new AppError('NOT_FOUND');
    if (t.e < this.clock.now().getTime()) throw new AppError('URL_EXPIRED');
    const f = await this.db.selectFrom('files').selectAll().where('id', '=', t.f).executeTakeFirst();
    if (!f || f.status !== 'AKTIF' || !f.storage_key) throw notFound('Berkas');
    const raw = await this.storage.get(f.storage_key);
    const body = f.encryption === 'ENVELOPE' && f.wrapped_dek ? this.crypto.openFile(raw, f.wrapped_dek) : raw;
    return { body, contentType: f.content_type };
  }

  /** Validasi daftar berkas yang dilampirkan: milik aktor, AKTIF, jenis sesuai, belum dipakai subjek lain. */
  async assertAttachable(tx: Tx, actorAccountId: string, fileIds: string[], kind: FileKind): Promise<void> {
    if (!fileIds.length) return;
    const rows = await tx.selectFrom('files').select(['id', 'owner_account_id', 'status', 'kind']).where('id', 'in', fileIds).execute();
    if (rows.length !== new Set(fileIds).size) throw new AppError('VALIDATION_ERROR', 'Sebagian berkas tidak ditemukan.', [{ field: 'fileIds', message: 'tidak ditemukan' }]);
    for (const r of rows) {
      if (r.owner_account_id !== actorAccountId || r.status !== 'AKTIF' || r.kind !== kind) {
        throw new AppError('VALIDATION_ERROR', `Berkas ${r.id} tidak valid untuk ${kind} (harus milik Anda, sudah diunggah, dan jenisnya sesuai).`);
      }
    }
  }

  async listForSubject(subjectType: FileSubject, subjectId: string) {
    return this.db
      .selectFrom('files')
      .select(['id', 'kind', 'sensitivity', 'content_type', 'size_bytes', 'status', 'created_at'])
      .where('subject_type', '=', subjectType)
      .where('subject_id', '=', subjectId)
      .where('status', '=', 'AKTIF')
      .orderBy('created_at')
      .execute();
  }
}
