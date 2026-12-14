import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ApiDoc } from '../../common/decorators/api-doc.decorator';
import { Auth, CurrentActor, RequestId } from '../../common/decorators/auth.decorator';
import type { Actor } from '../../common/request-context';
import { CreateDonationDto, ListDonationsQuery, UpdateDonationDto } from './donations.dto';
import { DonationsService } from './donations.service';

const DON_ID = '0193b7c2-0000-7000-8000-0000000000e1';

@ApiTags('06 Donation (Hibah)')
@Controller('donations')
export class DonationsController {
  constructor(private readonly svc: DonationsService) {}

  @Post()
  @HttpCode(201)
  @Auth({ role: 'DONATUR', donorVerified: true })
  @ApiDoc({ summary: 'Daftarkan hibah barang/makanan (alamat jemput dienkripsi)', description: 'Makanan: bestBefore ≥ sekarang + 2 jam, isHalal & isSealed wajib true. Barang: condition wajib. Lokasi di dalam wilayah uji coba. Hibah uang TIDAK termasuk MVP.', access: 'donatur TERVERIFIKASI', status: 201, idempotent: true, requirements: ['FR-020', 'FR-021', 'FR-022', 'T-ITM-01'], example: { id: DON_ID, status: 'DIAJUKAN', version: 1 }, errors: ['VALIDATION_ERROR', 'FORBIDDEN'] })
  create(@CurrentActor() actor: Actor, @Body() dto: CreateDonationDto, @RequestId() rid: string) {
    return this.svc.create(actor, dto, rid);
  }

  @Get()
  @Auth({ role: 'DONATUR', donorVerified: false })
  @ApiDoc({ summary: 'Hibah saya', access: 'donatur', paginated: true, requirements: ['FR-023'], example: [{ id: DON_ID, item: { name: 'Selimut', unit: 'lembar' }, kind: 'BARANG', status: 'TERVERIFIKASI', qtyTotal: 20, qtyDistributed: 0, bestBefore: null, preferredMethod: 'METODE_2', createdAt: '2026-12-14T08:00:00.000Z', version: 2 }] })
  list(@CurrentActor() actor: Actor, @Query() q: ListDonationsQuery) {
    return this.svc.listMine(actor, q);
  }

  @Get(':id')
  @Auth()
  @ApiDoc({ summary: 'Detail hibah (pemilik atau Admin)', access: 'donatur pemilik / admin', requirements: ['FR-023'], example: { id: DON_ID, status: 'TERVERIFIKASI', pickup: { lat: '-6.930100', lng: '107.720200', districtId: 'DEV-CIBIRU', address: 'Jl. …' }, version: 2 }, errors: ['NOT_FOUND'] })
  detail(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.detail(actor, id);
  }

  @Put(':id')
  @Auth({ role: 'DONATUR', donorVerified: true })
  @ApiDoc({ summary: 'Ubah hibah (field inti saat TERVERIFIKASI → verifikasi ulang; DALAM_PROSES terkunci)', access: 'donatur pemilik', idempotent: true, requirements: ['FR-024', 'PD-07', 'TD-26', 'T-ITM-03'], example: { id: DON_ID, status: 'DIAJUKAN', reverificationRequired: true, version: 3 }, errors: ['FIELDS_LOCKED', 'VERSION_CONFLICT', 'TRANSITION_NOT_ALLOWED'] })
  update(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateDonationDto, @RequestId() rid: string) {
    return this.svc.update(actor, id, dto, rid);
  }

  @Post(':id/withdraw')
  @HttpCode(200)
  @Auth({ role: 'DONATUR', donorVerified: false })
  @ApiDoc({ summary: 'Tarik hibah', access: 'donatur pemilik', idempotent: true, requirements: ['FR-024', 'T-ITM-07'], example: { id: DON_ID, status: 'DITARIK', cancelledMatch: false }, errors: ['ACTIVE_TRANSACTIONS', 'TRANSITION_NOT_ALLOWED', 'NOT_FOUND'] })
  withdraw(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @RequestId() rid: string) {
    return this.svc.withdraw(actor, id, rid);
  }
}
