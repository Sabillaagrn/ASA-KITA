import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ApiDoc } from '../../common/decorators/api-doc.decorator';
import { Auth, CurrentActor, RequestId } from '../../common/decorators/auth.decorator';
import type { Actor } from '../../common/request-context';
import { AdminPrimaryTransferDto, CreateOrganizationDto, InviteCpDto, PrimaryTransferDto, ReasonDto, SetPermissionsDto, UpdateOrganizationDto } from './organizations.dto';
import { OrganizationsService } from './organizations.service';

const ORG_ID = '0193b7c2-0000-7000-8000-0000000000c1';
const MEM_ID = '0193b7c2-0000-7000-8000-0000000000b1';
const ORG_VIEW = {
  id: ORG_ID, name: 'Posko Peduli RW 05', category: { code: 'DAPUR_UMUM_POSKO', label: 'Dapur umum/Posko bencana', other: null },
  addressLine: 'Jl. Cibiru Hilir No. 5, RT 02/RW 05', district: { id: 'DEV-CIBIRU', name: 'Cibiru' }, lat: '-6.937120', lng: '107.718060',
  description: 'Dapur umum warga terdampak banjir.', status: 'TERVERIFIKASI', publicNameConsent: false, verifiedAt: '2026-12-14T12:00:00.000Z', version: 4,
  quota: { active: 1, limit: 2 }, documents: [{ id: '0193…', kind: 'DOK_ORGANISASI', contentType: 'application/pdf', uploadedAt: '2026-12-14T10:10:00.000Z' }],
  lastDecision: { decision: 'TERVERIFIKASI', reasonCode: null, decidedAt: '2026-12-14T12:00:00.000Z' },
  myMembership: { id: MEM_ID, role: 'PRIMARY', status: 'TERVERIFIKASI', permissions: ['KELOLA_PENGAJUAN', 'KELOLA_PENERIMAAN', 'SETUJUI_ONGKIR'] },
  members: [
    { membershipId: MEM_ID, name: 'Rahmat', role: 'PRIMARY', status: 'TERVERIFIKASI', positionTitle: 'Ketua', permissions: ['KELOLA_PENGAJUAN', 'KELOLA_PENERIMAAN', 'SETUJUI_ONGKIR'], whatsapp: '+6281200000001', inviteExpiresAt: null, version: 3 },
    { membershipId: '0193…b2', name: 'Dewi', role: 'OPERATIONAL', status: 'TERVERIFIKASI', positionTitle: 'Bendahara', permissions: ['KELOLA_PENERIMAAN'], whatsapp: '+6281200000002', inviteExpiresAt: null, version: 2 },
  ],
};

@ApiTags('04 Organization')
@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly orgs: OrganizationsService) {}

  @Post()
  @HttpCode(201)
  @Auth()
  @ApiDoc({ summary: 'Daftarkan organisasi (pendaftar menjadi CP Utama; peran aktif → CP)', access: 'akun USER tanpa keanggotaan CP aktif', status: 201, idempotent: true, requirements: ['FR-080', 'FR-089', 'T-ORG-01'], example: { organizationId: ORG_ID, membershipId: MEM_ID, status: 'DRAF', version: 1 }, errors: ['ALREADY_CP', 'FORBIDDEN'] })
  create(@CurrentActor() actor: Actor, @Body() dto: CreateOrganizationDto, @RequestId() rid: string) {
    return this.orgs.create(actor, dto, rid);
  }

  @Get('current')
  @Auth({ role: 'CP', cpVerified: false })
  @ApiDoc({ summary: 'Organisasi saya, kuota, dokumen, dan daftar CP', description: 'No. WA CP lain hanya terlihat oleh CP Utama (TD-25).', access: 'cp (termasuk belum terverifikasi)', requirements: ['FR-118', 'FR-013'], example: ORG_VIEW })
  current(@CurrentActor() actor: Actor) {
    return this.orgs.current(actor);
  }

  @Patch('current')
  @Auth({ role: 'CP', cpVerified: false, primaryCp: true })
  @ApiDoc({ summary: 'Ubah data organisasi (field inti saat TERVERIFIKASI → verifikasi ulang)', access: 'cp-utama', requirements: ['FR-088', 'T-ORG-07', 'BR-30'], example: { id: ORG_ID, status: 'MENUNGGU_VERIFIKASI', version: 5, reverificationRequired: true }, errors: ['VERSION_CONFLICT', 'ADDRESS_LOCKED_ACTIVE_SHIPMENT', 'TRANSITION_NOT_ALLOWED'] })
  update(@CurrentActor() actor: Actor, @Body() dto: UpdateOrganizationDto, @RequestId() rid: string) {
    return this.orgs.update(actor, dto, rid);
  }

  @Post('current/submit')
  @HttpCode(200)
  @Auth({ role: 'CP', cpVerified: false, primaryCp: true })
  @ApiDoc({ summary: 'Kirim organisasi + berkas CP Utama ke verifikasi', description: 'Wajib: ≥1 DOK_ORGANISASI (subjek ORGANISASI), KTP dan SURAT_CP (subjek CP = membershipId).', access: 'cp-utama', idempotent: true, requirements: ['FR-084', 'FR-085', 'T-ORG-02', 'T-CP-03'], example: { organizationId: ORG_ID, status: 'MENUNGGU_VERIFIKASI', membershipStatus: 'MENUNGGU_VERIFIKASI' }, errors: ['EVIDENCE_REQUIRED', 'TRANSITION_NOT_ALLOWED'] })
  submit(@CurrentActor() actor: Actor, @RequestId() rid: string) {
    return this.orgs.submit(actor, rid);
  }

  @Post('current/invitations')
  @HttpCode(201)
  @Auth({ role: 'CP', primaryCp: true })
  @ApiDoc({ summary: 'Undang CP Operasional via WhatsApp (berlaku TO-11 = 7 hari)', access: 'cp-utama', status: 201, idempotent: true, requirements: ['FR-107', 'T-CP-01'], example: { membershipId: '0193…b3', status: 'DIUNDANG', inviteExpiresAt: '2026-12-21T10:00:00.000Z' }, errors: ['ALREADY_CP', 'DUPLICATE'] })
  invite(@CurrentActor() actor: Actor, @Body() dto: InviteCpDto, @RequestId() rid: string) {
    return this.orgs.invite(actor, dto.phone, dto.positionTitle, rid);
  }

  @Post('current/members/me/submit')
  @HttpCode(200)
  @Auth({ role: 'CP', cpVerified: false })
  @ApiDoc({ summary: 'CP mengirim KTP + surat penunjukan untuk verifikasi', access: 'cp (DIUNDANG/PERLU_REVISI)', idempotent: true, requirements: ['FR-085', 'T-CP-03', 'T-CP-05'], example: { membershipId: MEM_ID, status: 'MENUNGGU_VERIFIKASI' }, errors: ['EVIDENCE_REQUIRED', 'TRANSITION_NOT_ALLOWED'] })
  submitMember(@CurrentActor() actor: Actor, @RequestId() rid: string) {
    return this.orgs.submitMember(actor, rid);
  }

  @Put('current/members/:membershipId/permissions')
  @Auth({ role: 'CP', primaryCp: true })
  @ApiDoc({ summary: 'Atur izin CP Operasional (hanya 3 izin yang dapat didelegasikan)', access: 'cp-utama', requirements: ['FR-118', 'BR-20', 'A2'], example: { membershipId: '0193…b2', permissions: ['KELOLA_PENERIMAAN', 'SETUJUI_ONGKIR'] }, errors: ['FORBIDDEN', 'NOT_FOUND'] })
  permissions(@CurrentActor() actor: Actor, @Param('membershipId', ParseUUIDPipe) id: string, @Body() dto: SetPermissionsDto, @RequestId() rid: string) {
    return this.orgs.setPermissions(actor, id, dto.permissions, rid);
  }

  @Post('current/members/:membershipId/deactivate')
  @HttpCode(200)
  @Auth({ role: 'CP', cpVerified: false })
  @ApiDoc({ summary: 'Nonaktifkan CP (CP Utama) atau keluar (`me`)', access: 'cp-utama, atau CP sendiri', idempotent: true, requirements: ['FR-108', 'T-CP-07'], example: { membershipId: '0193…b2', status: 'NONAKTIF' }, errors: ['PRIMARY_CP_TRANSFER_REQUIRED', 'PERMISSION_REQUIRED', 'NOT_FOUND'] })
  deactivateMember(@CurrentActor() actor: Actor, @Param('membershipId') id: string, @Body() dto: ReasonDto, @RequestId() rid: string) {
    return this.orgs.deactivateMember(actor, id, dto.reasonCode, rid);
  }

  @Post('current/primary-transfer')
  @HttpCode(200)
  @Auth({ role: 'CP', primaryCp: true })
  @ApiDoc({ summary: 'Alihkan peran CP Utama (wajib OTP step-up ≤ 15 menit)', access: 'cp-utama + step-up', idempotent: true, requirements: ['FR-119', 'TD-18'], example: { organizationId: ORG_ID, newPrimaryMembershipId: '0193…b2', previousPrimaryMembershipId: MEM_ID }, errors: ['STEP_UP_REQUIRED', 'BUSINESS_RULE_VIOLATION', 'NOT_FOUND'] })
  transfer(@CurrentActor() actor: Actor, @Body() dto: PrimaryTransferDto, @RequestId() rid: string) {
    return this.orgs.transferPrimary(actor, dto.targetMembershipId, rid);
  }

  @Post('current/deactivate')
  @HttpCode(200)
  @Auth({ role: 'CP', cpVerified: false, primaryCp: true })
  @ApiDoc({ summary: 'Nonaktifkan organisasi', access: 'cp-utama', idempotent: true, requirements: ['FR-139', 'T-ORG-09'], example: { organizationId: ORG_ID, status: 'NONAKTIF' }, errors: ['ACTIVE_TRANSACTIONS', 'TRANSITION_NOT_ALLOWED'] })
  deactivate(@CurrentActor() actor: Actor, @Body() dto: ReasonDto, @RequestId() rid: string) {
    return this.orgs.deactivateOrganization(actor, dto.reasonCode, rid);
  }
}

@ApiTags('05 Contact Person')
@Controller()
export class InvitationsController {
  constructor(private readonly orgs: OrganizationsService) {}

  @Post('invitations/:token/accept')
  @HttpCode(200)
  @Auth()
  @ApiDoc({ summary: 'Terima undangan CP (No. WA akun harus sama dengan undangan)', access: 'akun', idempotent: true, requirements: ['FR-107', 'SC-N17'], example: { membershipId: '0193…b3', organizationId: ORG_ID, status: 'DIUNDANG', next: 'Unggah KTP dan SURAT_CP (subjectType=CP), lalu POST /organizations/current/members/me/submit' }, errors: ['NOT_FOUND', 'INVITATION_EXPIRED', 'FORBIDDEN', 'ALREADY_CP'] })
  accept(@CurrentActor() actor: Actor, @Param('token') token: string, @RequestId() rid: string) {
    return this.orgs.acceptInvitation(actor, token, rid);
  }

  @Get('admin/organizations/:id/members')
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Organisasi + daftar CP untuk Admin (tanpa No. WA)', description: 'Dipakai untuk memilih CP Operasional TERVERIFIKASI saat Admin mengalihkan CP Utama yang tidak aktif. `accountStatus` menunjukkan apakah akun CP Utama masih AKTIF.', access: 'admin', requirements: ['FR-119'], example: { id: ORG_ID, name: 'Posko Peduli RW 05 Cibiru', status: 'TERVERIFIKASI', districtName: 'Cibiru', members: [{ membershipId: '0193…b2', name: 'Siti Rahmawati', role: 'PRIMARY', status: 'TERVERIFIKASI', positionTitle: 'Ketua Posko', accountStatus: 'AKTIF' }] }, errors: ['NOT_FOUND'] })
  adminMembers(@Param('id', ParseUUIDPipe) id: string) {
    return this.orgs.adminMembers(id);
  }

  @Post('admin/organizations/:id/primary-transfer')
  @HttpCode(200)
  @Auth({ role: 'ADMIN', freshStepUp: true })
  @ApiDoc({ summary: 'Admin mengalihkan CP Utama bila CP Utama tidak aktif', access: 'admin + step-up +BR-29', idempotent: true, requirements: ['FR-119'], example: { organizationId: ORG_ID, newPrimaryMembershipId: '0193…b2', previousPrimaryMembershipId: MEM_ID }, errors: ['TRANSITION_NOT_ALLOWED', 'CONFLICT_OF_INTEREST', 'BUSINESS_RULE_VIOLATION'] })
  adminTransfer(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AdminPrimaryTransferDto, @RequestId() rid: string) {
    return this.orgs.adminTransferPrimary(actor, id, dto.targetMembershipId, dto.reason, rid);
  }
}
