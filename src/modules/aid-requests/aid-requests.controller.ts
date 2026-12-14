import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ApiDoc } from '../../common/decorators/api-doc.decorator';
import { Auth, CurrentActor, RequestId } from '../../common/decorators/auth.decorator';
import type { Actor } from '../../common/request-context';
import { AidRequestDraftDto, CancelAidRequestDto, CreateAidRequestDto, ListAidRequestsQuery, ReviseAidRequestDto } from './aid-requests.dto';
import { AidRequestsService } from './aid-requests.service';

const REQ_ID = '0193b7c2-0000-7000-8000-0000000000d1';
const STEP = { step: 2, label: 'Terverifikasi, menunggu hibah yang cocok', tone: 'normal' };

@ApiTags('05 Aid Request (Pengajuan)')
@Controller()
export class AidRequestsController {
  constructor(private readonly svc: AidRequestsService) {}

  @Post('aid-requests')
  @HttpCode(201)
  @Auth({ role: 'CP', cpPermission: 'KELOLA_PENGAJUAN' })
  @ApiDoc({ summary: 'Buat pengajuan kebutuhan (kuota aktif per organisasi, filter kata terlarang)', access: 'cp:KELOLA_PENGAJUAN; organisasi TERVERIFIKASI', status: 201, idempotent: true, requirements: ['FR-087', 'FR-015', 'BR-05', 'T-REQ-01'], example: { id: REQ_ID, status: 'DIAJUKAN', displayStep: { step: 1, label: 'Diajukan', tone: 'normal' }, version: 1, quota: { active: 1, limit: 2 } }, errors: ['QUOTA_EXCEEDED', 'BLOCKED_WORDS', 'FORBIDDEN', 'VALIDATION_ERROR'] })
  create(@CurrentActor() actor: Actor, @Body() dto: CreateAidRequestDto, @RequestId() rid: string) {
    return this.svc.create(actor, dto, rid);
  }

  @Post('aid-requests/preview')
  @HttpCode(200)
  @Auth({ role: 'CP', cpPermission: 'KELOLA_PENGAJUAN' })
  @ApiDoc({ summary: 'Pratinjau kartu yang dilihat Donatur + skor indikatif (tidak menyimpan)', description: 'Kontrak Task 04 menulis GET dengan body; diimplementasikan sebagai POST karena GET dengan body tidak didukung banyak klien (lihat api-changelog).', access: 'cp:KELOLA_PENGAJUAN', requirements: ['FR-016'], example: { donorCard: { item: { name: 'Selimut', unit: 'lembar' }, qtyRequested: 40, urgencyLabel: 'Mendesak', organization: { category: 'Dapur umum/Posko bencana', districtName: 'Cibiru' }, beneficiaries: 40, reasonText: '…' }, indicativeScore: { sDisplay: 64, note: '…' } }, errors: ['BLOCKED_WORDS', 'VALIDATION_ERROR'] })
  preview(@CurrentActor() actor: Actor, @Body() dto: AidRequestDraftDto) {
    return this.svc.preview(actor, dto);
  }

  @Get('aid-requests')
  @Auth({ role: 'CP', cpVerified: false })
  @ApiDoc({ summary: 'Daftar pengajuan organisasi saya (langkah tampilan §7.5, sDisplay)', access: 'cp', paginated: true, requirements: ['FR-017', 'SKPL §7.5'], example: [{ id: REQ_ID, item: { name: 'Selimut', unit: 'lembar' }, qtyRequested: 40, qtyFulfilled: 0, urgency: 'MENDESAK', status: 'TERVERIFIKASI', displayStep: STEP, sDisplay: 64, activeShipmentId: null, createdAt: '2026-12-14T08:00:00.000Z', version: 2 }] })
  list(@CurrentActor() actor: Actor, @Query() q: ListAidRequestsQuery) {
    return this.svc.listForOrganization(actor, q);
  }

  @Get('aid-requests/:id')
  @Auth()
  @ApiDoc({ summary: 'Detail pengajuan (CP organisasi sama atau Admin)', access: 'cp (organisasi sama) / admin', requirements: ['FR-017'], example: { id: REQ_ID, status: 'TERVERIFIKASI', displayStep: STEP, score: { sStored: '63.8', sDisplay: 64 }, version: 2 }, errors: ['NOT_FOUND'] })
  detail(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.detail(actor, id);
  }

  @Put('aid-requests/:id')
  @Auth({ role: 'CP', cpPermission: 'KELOLA_PENGAJUAN' })
  @ApiDoc({ summary: 'Revisi pengajuan berstatus PERLU_REVISI → DIAJUKAN', access: 'cp:KELOLA_PENGAJUAN', idempotent: true, requirements: ['FR-018', 'T-REQ-05b'], example: { id: REQ_ID, status: 'DIAJUKAN', displayStep: { step: 1, label: 'Diajukan', tone: 'normal' }, version: 4 }, errors: ['VERSION_CONFLICT', 'TRANSITION_NOT_ALLOWED', 'BLOCKED_WORDS'] })
  revise(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReviseAidRequestDto, @RequestId() rid: string) {
    return this.svc.revise(actor, id, dto, rid);
  }

  @Post('aid-requests/:id/cancel')
  @HttpCode(200)
  @Auth({ role: 'CP', cpPermission: 'KELOLA_PENGAJUAN' })
  @ApiDoc({ summary: 'Batalkan pengajuan (matching DICOCOKKAN ikut dibatalkan)', access: 'cp:KELOLA_PENGAJUAN', idempotent: true, requirements: ['FR-019', 'T-REQ-07', 'T-MAT-06'], example: { id: REQ_ID, status: 'DIBATALKAN', cancelledMatch: false }, errors: ['ACTIVE_TRANSACTIONS', 'TRANSITION_NOT_ALLOWED', 'NOT_FOUND'] })
  cancel(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelAidRequestDto, @RequestId() rid: string) {
    return this.svc.cancel(actor, id, dto.reasonCode, rid);
  }

  @Get('admin/aid-requests')
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Daftar semua pengajuan (Admin)', access: 'admin', paginated: true, requirements: ['FR-025'], example: [{ id: REQ_ID, status: 'TERVERIFIKASI', urgency: 'MENDESAK', qtyRequested: 40, qtyFulfilled: 0, organizationName: 'Posko Peduli RW 05', itemName: 'Selimut', createdAt: '2026-12-14T08:00:00.000Z' }] })
  adminList(@Query() q: ListAidRequestsQuery) {
    return this.svc.adminList(q);
  }
}
