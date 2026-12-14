import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ApiDoc } from '../../common/decorators/api-doc.decorator';
import { Auth, CurrentActor, RequestId } from '../../common/decorators/auth.decorator';
import type { Actor } from '../../common/request-context';
import { CalibrationDto, ChecklistDto, DecisionDto, FieldVisitDto, FlagDto, KtpRequestDto, QueueTypeParam, SubjectParam, SuspensionDto } from './verification.dto';
import { VerificationService } from './verification.service';

const ID = '0193b7c2-0000-7000-8000-0000000000c1';

@ApiTags('08 Admin — Verifikasi & Moderasi')
@Controller('admin')
export class VerificationController {
  constructor(private readonly svc: VerificationService) {}

  @Get('queues/:type')
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Antrean verifikasi per jenis (urut terlama; penanda SLA TO-07)', access: 'admin', requirements: ['FR-025', 'FR-026', 'TO-07'], example: [{ id: ID, label: 'Posko Peduli RW 05', status: 'MENUNGGU_VERIFIKASI', waitingSince: '2026-12-13T08:00:00.000Z', slaBreached: false, extra: { districtId: 'DEV-CIBIRU' } }] })
  queue(@Param() p: QueueTypeParam) {
    return this.svc.queue(p.type);
  }

  @Get('subjects/:type/:id')
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Panel subjek verifikasi: data, berkas (metadata), daftar periksa, riwayat', description: 'Admin dengan deklarasi konflik kepentingan atas subjek ditolak (CONFLICT_OF_INTEREST). Untuk DONATUR, akses identitas dicatat di audit (DONOR_IDENTITY_ACCESSED). Konten berkas dibuka via GET /files/{id}/view-url.', access: 'admin', requirements: ['FR-026', 'FR-027', 'FR-127', 'BR-34'], example: { type: 'ORGANISASI', id: ID, status: 'MENUNGGU_VERIFIKASI', version: 3, data: { name: 'Posko Peduli RW 05' }, checklist: [{ itemCode: 'CK-ORG-01', label: 'Dokumen organisasi terbaca', rule: 'WAJIB', result: null, checkedAt: null }], files: [], decisions: [], history: [] }, errors: ['NOT_FOUND', 'CONFLICT_OF_INTEREST'] })
  subject(@CurrentActor() actor: Actor, @Param() p: SubjectParam, @RequestId() rid: string) {
    return this.svc.subjectView(actor, p.type, p.id, rid);
  }

  @Put('subjects/:type/:id/checklist')
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Catat hasil butir daftar periksa (append-only; hasil terakhir yang berlaku)', access: 'admin', requirements: ['FR-027', 'BR-19'], example: { checklist: [{ itemCode: 'CK-ORG-01', label: 'Dokumen organisasi terbaca', rule: 'WAJIB', result: 'LOLOS', checkedAt: '2026-12-14T09:00:00.000Z' }] }, errors: ['VALIDATION_ERROR', 'CONFLICT_OF_INTEREST'] })
  checklist(@CurrentActor() actor: Actor, @Param() p: SubjectParam, @Body() dto: ChecklistDto, @RequestId() rid: string) {
    return this.svc.saveChecklist(actor, p.type, p.id, dto.items, rid);
  }

  @Post('subjects/:type/:id/decision')
  @HttpCode(200)
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Putuskan verifikasi: TERVERIFIKASI / PERLU_REVISI / DITOLAK', description: 'TERVERIFIKASI menuntut semua butir wajib LOLOS (CHECKLIST_INCOMPLETE). Organisasi hanya dapat diverifikasi bila CP Utama TERVERIFIKASI (BR-19, CK-ORG-05 otomatis). Verifikasi PENGAJUAN mengisi first_verified_at dan menyimpan snapshot skor (score-v1).', access: 'admin', idempotent: true, requirements: ['FR-028', 'FR-029', 'BR-19', 'BR-29', 'T-DON-02..05', 'T-ORG-03..05', 'T-CP-04..06', 'T-REQ-02..04', 'T-ITM-02..04'], example: { id: ID, type: 'PENGAJUAN', status: 'TERVERIFIKASI', decisionId: '0193…', appealWindowEndsAt: null, score: { snapshotId: '0193…', sStored: '0.7125', sDisplay: '71' } }, errors: ['CHECKLIST_INCOMPLETE', 'PRIMARY_CP_NOT_VERIFIED', 'TRANSITION_NOT_ALLOWED', 'VERSION_CONFLICT', 'CONFLICT_OF_INTEREST'] })
  decide(@CurrentActor() actor: Actor, @Param() p: SubjectParam, @Body() dto: DecisionDto, @RequestId() rid: string) {
    return this.svc.decide(actor, p.type, p.id, dto.decision, dto.reasonCode, dto.reasonText, dto.version, rid);
  }

  @Post('subjects/DONATUR/:id/request-ktp')
  @HttpCode(200)
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Minta KTP Donatur (CK-DON-05 terpicu) → PERLU_REVISI', access: 'admin', idempotent: true, requirements: ['FR-007', 'CK-DON-05', 'T-DON-03'], example: { donorId: ID, status: 'PERLU_REVISI', ktpRequired: true, indicator: 'b' }, errors: ['TRANSITION_NOT_ALLOWED', 'NOT_FOUND'] })
  ktp(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: KtpRequestDto, @RequestId() rid: string) {
    return this.svc.requestKtp(actor, id, dto.indicator, rid);
  }

  @Post('aid-requests/:id/calibration')
  @HttpCode(200)
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Kalibrasi urgensi / jumlah rentan terverifikasi (snapshot ulang bila TERVERIFIKASI)', access: 'admin', idempotent: true, requirements: ['FR-110', 'BR-30'], example: { aidRequestId: ID, urgencyVerified: 'MINGGU_INI', vulnerableCountVerified: 12, snapshot: { snapshotId: '0193…', sStored: '0.6400', sDisplay: '64' } }, errors: ['TRANSITION_NOT_ALLOWED', 'VERSION_CONFLICT', 'VALIDATION_ERROR'] })
  calibrate(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CalibrationDto, @RequestId() rid: string) {
    return this.svc.calibrate(actor, id, dto, rid);
  }

  @Post('flags')
  @HttpCode(201)
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Pasang tanda (DICURIGAI membatalkan matching yang belum disetujui)', access: 'admin', status: 201, idempotent: true, requirements: ['FR-106', 'FR-122'], example: { id: '0193…', subjectType: 'ORGANISASI', subjectId: ID, kind: 'DICURIGAI', setAt: '2026-12-14T09:00:00.000Z', cancelledMatches: 1 }, errors: ['DUPLICATE'] })
  flag(@CurrentActor() actor: Actor, @Body() dto: FlagDto, @RequestId() rid: string) {
    return this.svc.setFlag(actor, dto.subjectType, dto.subjectId, dto.kind, dto.reasonCode, rid);
  }

  @Delete('flags/:id')
  @HttpCode(204)
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Cabut tanda', access: 'admin', status: 204, requirements: ['FR-106'], errors: ['NOT_FOUND'] })
  clearFlag(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @RequestId() rid: string) {
    return this.svc.clearFlag(actor, id, rid);
  }

  @Post('suspensions')
  @HttpCode(200)
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Tangguhkan Donatur atau Organisasi', description: 'Penangguhan membatalkan matching DICOCOKKAN dan memberi tanda DITAHAN pada pengiriman yang belum DIKIRIM (FR-133).', access: 'admin', idempotent: true, requirements: ['FR-133', 'T-DON-07', 'T-DON-08', 'T-ORG-08'], example: { subjectType: 'ORGANISASI', subjectId: ID, status: 'DITANGGUHKAN', cancelledMatches: 1, heldShipments: 0 }, errors: ['TRANSITION_NOT_ALLOWED', 'CONFLICT_OF_INTEREST'] })
  suspend(@CurrentActor() actor: Actor, @Body() dto: SuspensionDto, @RequestId() rid: string) {
    return this.svc.suspend(actor, dto.subjectType, dto.subjectId, dto.reason, false, rid);
  }

  @Post('reinstatements')
  @HttpCode(200)
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Pulihkan Donatur atau Organisasi yang ditangguhkan', access: 'admin', idempotent: true, requirements: ['FR-133', 'T-DON-08', 'T-ORG-08b'], example: { subjectType: 'ORGANISASI', subjectId: ID, status: 'TERVERIFIKASI', cancelledMatches: 0, heldShipments: 0 }, errors: ['TRANSITION_NOT_ALLOWED', 'CONFLICT_OF_INTEREST'] })
  reinstate(@CurrentActor() actor: Actor, @Body() dto: SuspensionDto, @RequestId() rid: string) {
    return this.svc.suspend(actor, dto.subjectType, dto.subjectId, dto.reason, true, rid);
  }

  @Get('duplicates')
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Kandidat duplikat organisasi (pg_trgm + kecamatan)', access: 'admin', requirements: ['FR-086'], example: [{ id: '0193…', otherOrganizationId: '0193…', name: 'Posko Peduli RW5', status: 'TERVERIFIKASI', reason: 'NAMA_MIRIP', similarity: '0.82', reviewedAt: null }] })
  duplicates(@Query('organizationId', ParseUUIDPipe) id: string) {
    return this.svc.duplicates(id);
  }

  @Post('field-visits')
  @HttpCode(201)
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Catat kunjungan lapangan (luring)', access: 'admin', status: 201, idempotent: true, requirements: ['FR-087'], example: { id: '0193…', organizationId: ID, executor: 'Relawan Kecamatan Cibiru', visitedOn: '2026-12-13', result: 'SESUAI', recordedAt: '2026-12-14T09:00:00.000Z' } })
  fieldVisit(@CurrentActor() actor: Actor, @Body() dto: FieldVisitDto, @RequestId() rid: string) {
    return this.svc.recordFieldVisit(actor, dto, rid);
  }
}
