import { Body, Controller, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ApiDoc } from '../../common/decorators/api-doc.decorator';
import { Auth, CurrentActor, RequestId } from '../../common/decorators/auth.decorator';
import type { Actor } from '../../common/request-context';
import { CreateDonorProfileDto, UpdateDonorProfileDto } from './donors.dto';
import { DonorsService } from './donors.service';

const EX = { accountId: '0193b7c2-0000-7000-8000-0000000000a1', verificationStatus: 'MENUNGGU_VERIFIKASI', displayName: null, isAnonymous: true, ktpRequired: false, verifiedAt: null, version: 1, lastDecision: null };

@ApiTags('03 Donor')
@Controller('donor-profile')
export class DonorsController {
  constructor(private readonly donors: DonorsService) {}

  @Post()
  @HttpCode(201)
  @Auth()
  @ApiDoc({ summary: 'Daftar sebagai Donatur (peran aktif sesi → DONATUR)', access: 'akun USER tanpa profil Donatur', status: 201, idempotent: true, requirements: ['UC-04', 'T-DON-01', 'FR-041'], example: EX, errors: ['DUPLICATE', 'FORBIDDEN'] })
  create(@CurrentActor() actor: Actor, @Body() dto: CreateDonorProfileDto, @RequestId() rid: string) {
    return this.donors.create(actor, dto, rid);
  }

  @Get()
  @Auth({ role: 'DONATUR' })
  @ApiDoc({ summary: 'Profil Donatur saya + keputusan verifikasi terakhir', access: 'donatur', example: EX, errors: ['NOT_FOUND', 'ROLE_REQUIRED'] })
  get(@CurrentActor() actor: Actor) {
    return this.donors.get(actor);
  }

  @Patch()
  @Auth({ role: 'DONATUR' })
  @ApiDoc({ summary: 'Ubah preferensi anonim / nama tampilan', access: 'donatur', requirements: ['FR-071'], example: { ...EX, isAnonymous: false, displayName: 'Keluarga Budi', version: 2 } })
  update(@CurrentActor() actor: Actor, @Body() dto: UpdateDonorProfileDto, @RequestId() rid: string) {
    return this.donors.update(actor, dto, rid);
  }

  @Post('resubmit')
  @HttpCode(200)
  @Auth({ role: 'DONATUR' })
  @ApiDoc({ summary: 'Kirim ulang verifikasi setelah PERLU_REVISI (unggah KTP bila diminta)', access: 'donatur', idempotent: true, requirements: ['T-DON-04', 'CK-DON-05'], example: { ...EX, version: 3 }, errors: ['TRANSITION_NOT_ALLOWED', 'EVIDENCE_REQUIRED'] })
  resubmit(@CurrentActor() actor: Actor, @RequestId() rid: string) {
    return this.donors.resubmit(actor, rid);
  }
}
