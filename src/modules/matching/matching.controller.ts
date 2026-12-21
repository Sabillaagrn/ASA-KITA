import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ApiDoc } from '../../common/decorators/api-doc.decorator';
import { Auth, CurrentActor, RequestId } from '../../common/decorators/auth.decorator';
import type { Actor } from '../../common/request-context';
import type { BusinessParams } from '../platform/business-config.service';
import { AdminMatchesQuery, ApproveMatchDto, CandidateRunDto, CreateConfigDto, CreateMatchDto, ReasonTextDto, RejectMatchDto, ScoreReplayDto } from './matching.dto';
import { MatchingService } from './matching.service';

const ID = '0193b7c2-0000-7000-8000-0000000000f1';

@ApiTags('07 Scoring & Matching')
@Controller()
export class MatchingController {
  constructor(private readonly svc: MatchingService) {}

  @Get('admin/match-queue')
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Antrean hibah TERVERIFIKASI untuk dicocokkan (makanan & kedaluwarsa terdekat dulu)', access: 'admin', requirements: ['FR-032'], example: [{ donationId: ID, item: 'Nasi kotak', kind: 'MAKANAN', qtyAvailable: 30, bestBefore: '2026-12-14T15:00:00.000Z', verifiedAt: '2026-12-14T08:00:00.000Z', preferredMethod: 'METODE_1', district: 'Cibiru' }] })
  queue() {
    return this.svc.matchQueue();
  }

  @Post('admin/candidate-runs')
  @HttpCode(201)
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Hitung kandidat: filter E1–E8 dulu, lalu skor & peringkat deterministik (snapshot per pengajuan)', access: 'admin', status: 201, idempotent: true, requirements: ['FR-031', 'FR-121', 'SKPL §8'], example: { candidateRunId: ID, evaluatedAt: '2026-12-14T08:00:00.000Z', algorithmVersion: 'score-v1', configVersion: 1, validUntil: '2026-12-14T08:15:00.000Z', assumptions: ['RD-01'], candidates: [{ rank: 1, recommended: true, donationId: '0193…', aidRequestId: '0193…', organization: { category: 'Dapur umum/Posko bencana', districtName: 'Cibiru' }, distanceKm: '3.2', allocationQty: 20, score: { u: 100, k: 93, l: 87, p: 75, sExact: '90.6500', sStored: '90.7', sDisplay: 91, snapshotId: '0193…' }, explanation: ['U=100 (MENDESAK)'] }], excluded: [{ donationId: '0193…', aidRequestId: '0193…', failedFilters: ['E5: jarak 12,4 km di luar radius 10 km'], distanceKm: '12.4' }] }, errors: ['NOT_FOUND', 'TRANSITION_NOT_ALLOWED', 'VALIDATION_ERROR'] })
  run(@CurrentActor() actor: Actor, @Body() dto: CandidateRunDto, @RequestId() rid: string) {
    return this.svc.createRun(actor, dto, rid);
  }

  @Get('admin/candidate-runs/:id')
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Lihat hasil kandidat tersimpan + penjelasan', access: 'admin', requirements: ['FR-121'], example: { candidateRunId: ID, stale: false, candidates: [], excluded: [] }, errors: ['NOT_FOUND'] })
  getRun(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.getRun(id);
  }

  @Post('admin/matches')
  @HttpCode(201)
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Buat matching dari hasil kandidat (≤ 15 menit), CK-MAT wajib lolos', description: 'Alokasi ganda dicegah oleh kunci baris (donations → aid_requests) dan indeks unik parsial matches_one_active_per_donation/request. Permintaan paralel kedua mendapat 409 ACTIVE_MATCH_EXISTS.', access: 'admin (tanpa konflik kepentingan)', status: 201, idempotent: true, requirements: ['FR-066', 'FR-103', 'FR-111', 'T-MAT-01', 'T-REQ-05', 'T-ITM-05', 'I-1'], example: { matchId: ID, status: 'DICOCOKKAN', qtyAllocated: 20, chosenRank: 1, responseDeadline: '2026-12-17T08:00:00.000Z' }, errors: ['ACTIVE_MATCH_EXISTS', 'CANDIDATE_RUN_STALE', 'CHECKLIST_INCOMPLETE', 'CONFLICT_OF_INTEREST', 'VERSION_CONFLICT', 'BUSINESS_RULE_VIOLATION'] })
  createMatch(@CurrentActor() actor: Actor, @Body() dto: CreateMatchDto, @RequestId() rid: string) {
    return this.svc.createMatch(actor, dto, rid);
  }

  @Get('admin/matches')
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Daftar matching per status (default DICOCOKKAN = menunggu jawaban Donatur)', access: 'admin', requirements: ['T-MAT-06'], example: [{ matchId: ID, status: 'DICOCOKKAN', item: { name: 'Selimut', unit: 'lembar' }, qtyAllocated: 20, organizationName: 'Posko Peduli RW 05 Cibiru', districtName: 'Cibiru', donorLabel: 'Budi S.', donationId: ID, aidRequestId: ID, responseDeadline: '2026-12-17T08:00:00.000Z', createdAt: '2026-12-15T08:00:00.000Z' }] })
  adminMatches(@Query() q: AdminMatchesQuery) {
    return this.svc.adminMatches(q.status ?? 'DICOCOKKAN');
  }

  @Post('admin/matches/:id/cancel')
  @HttpCode(200)
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Batalkan matching DICOCOKKAN (hibah & pengajuan kembali TERVERIFIKASI)', access: 'admin', idempotent: true, requirements: ['T-MAT-06'], example: { matchId: ID, status: 'DIBATALKAN' }, errors: ['TRANSITION_NOT_ALLOWED', 'NOT_FOUND'] })
  cancel(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonTextDto, @RequestId() rid: string) {
    return this.svc.adminCancel(actor, id, dto.reason, rid);
  }

  @Get('donor/matches')
  @Auth({ role: 'DONATUR', donorVerified: false })
  @ApiDoc({ summary: 'Matching untuk hibah saya (penerima tampil sebagai kategori + kecamatan)', access: 'donatur', requirements: ['FR-035', 'SKPL §9.3'], example: [{ matchId: ID, status: 'DICOCOKKAN', donationId: '0193…', item: { name: 'Selimut', unit: 'lembar' }, qtyAllocated: 20, responseDeadline: '2026-12-17T08:00:00.000Z', deliveryMethod: null, recipient: { category: 'Dapur umum/Posko bencana', districtName: 'Cibiru', distanceKm: '3.2', beneficiaries: 40, urgencyLabel: 'Mendesak', reasonText: '…' }, sDisplay: 91, shipmentId: null }] })
  donorMatches(@CurrentActor() actor: Actor) {
    return this.svc.donorMatches(actor);
  }

  @Post('donor/matches/:id/approve')
  @HttpCode(200)
  @Auth({ role: 'DONATUR', donorVerified: false })
  @ApiDoc({ summary: 'Setujui matching dan pilih metode kirim (membuat pengiriman MENUNGGU_RINCIAN)', description: 'METODE_1: respons memuat nama organisasi, alamat, dan CP Utama (DATA_DISCLOSED dicatat). METODE_2: hanya kategori + kecamatan. Donatur anonim + METODE_1 wajib acknowledgedAnonymityWarning=true.', access: 'donatur pemilik', idempotent: true, requirements: ['FR-036', 'T-MAT-02', 'T-SHP-01'], example: { matchId: ID, status: 'DISETUJUI_DONATUR', deliveryMethod: 'METODE_2', shipment: { id: '0193…', status: 'MENUNGGU_RINCIAN', detailsDeadline: '2026-12-16T08:00:00.000Z' }, recipient: { category: 'Dapur umum/Posko bencana', districtName: 'Cibiru' } }, errors: ['ALREADY_DECIDED', 'DEADLINE_PASSED', 'VALIDATION_ERROR', 'NOT_FOUND'] })
  approve(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ApproveMatchDto, @RequestId() rid: string) {
    return this.svc.donorApprove(actor, id, dto, rid);
  }

  @Post('donor/matches/:id/reject')
  @HttpCode(200)
  @Auth({ role: 'DONATUR', donorVerified: false })
  @ApiDoc({ summary: 'Tolak matching (hibah & pengajuan dilepas; evaluasi bias)', access: 'donatur pemilik', idempotent: true, requirements: ['FR-037', 'T-MAT-03', 'T-REQ-06', 'T-ITM-06'], example: { matchId: ID, status: 'DITOLAK_DONATUR', biasFlagged: false }, errors: ['ALREADY_DECIDED', 'VALIDATION_ERROR', 'NOT_FOUND'] })
  reject(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RejectMatchDto, @RequestId() rid: string) {
    return this.svc.donorReject(actor, id, dto.reasonCode, dto.reasonText, rid);
  }

  @Post('admin/score-replays')
  @HttpCode(200)
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Hitung ulang skor dari snapshot (bukti reproduksibilitas, tanpa mengubah data)', access: 'admin', requirements: ['FR-121', 'NFR-029'], example: { scoreSnapshotId: ID, algorithmVersion: 'score-v1', configVersion: 1, identical: true, stored: { u: 100, k: 63, l: 0, p: 100, sExact: '70.7500', sStored: '70.8' }, recomputed: { sExact: '70.7500', sStored: '70.8' } }, errors: ['NOT_FOUND'] })
  replay(@Body() dto: ScoreReplayDto) {
    return this.svc.replay(dto.scoreSnapshotId);
  }

  @Get('admin/config-versions')
  @Auth({ role: 'ADMIN', adminPermission: 'KELOLA_KONFIGURASI' })
  @ApiDoc({ summary: 'Daftar versi konfigurasi bisnis', access: 'admin + KELOLA_KONFIGURASI', requirements: ['FR-060'], example: [{ id: ID, version: 1, isActive: true, reason: 'Nilai awal', params: {} }] })
  configs() {
    return this.svc.listConfigs();
  }

  @Post('admin/config-versions')
  @HttpCode(201)
  @Auth({ role: 'ADMIN', adminPermission: 'KELOLA_KONFIGURASI' })
  @ApiDoc({ summary: 'Buat versi konfigurasi baru (belum aktif)', access: 'admin + KELOLA_KONFIGURASI', status: 201, idempotent: true, requirements: ['FR-060', 'TD-27'], example: { id: ID, version: 2, isActive: false, params: {} }, errors: ['BUSINESS_RULE_VIOLATION', 'VALIDATION_ERROR'] })
  createConfig(@CurrentActor() actor: Actor, @Body() dto: CreateConfigDto, @RequestId() rid: string) {
    return this.svc.createConfig(actor, { params: dto.params as Partial<BusinessParams>, reason: dto.reason }, rid);
  }

  @Post('admin/config-versions/:id/activate')
  @HttpCode(200)
  @Auth({ role: 'ADMIN', adminPermission: 'KELOLA_KONFIGURASI', freshStepUp: true })
  @ApiDoc({ summary: 'Aktifkan versi konfigurasi (Admin berbeda dari pembuat)', access: 'admin + KELOLA_KONFIGURASI + step-up', idempotent: true, requirements: ['FR-060', 'TD-27'], example: { id: ID, version: 2, isActive: true }, errors: ['FORBIDDEN', 'ALREADY_DECIDED', 'NOT_FOUND', 'STEP_UP_REQUIRED'] })
  activate(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @RequestId() rid: string) {
    return this.svc.activateConfig(actor, id, rid);
  }
}
