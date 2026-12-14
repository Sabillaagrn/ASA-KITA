import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { ApiQuery, ApiTags } from '@nestjs/swagger';
import { ApiDoc } from '../../common/decorators/api-doc.decorator';
import { Auth, CurrentActor, Public, RequestId } from '../../common/decorators/auth.decorator';
import { AppError } from '../../common/errors/app-error';
import type { Actor, AppRequest } from '../../common/request-context';
import type { AdminPermission } from '../../database/db.types';
import { ADMIN_PERMISSIONS, AdminActivationDto, ConflictDeclarationDto, CreateAdminRequestDto, RevokeNowDto } from './admin.dto';
import { AdminGovernanceService } from './admin-governance.service';

@ApiTags('19 Admin governance')
@Controller()
export class AdminGovernanceController {
  constructor(private readonly gov: AdminGovernanceService) {}

  @Post('auth/admin-activation')
  @Public()
  @HttpCode(204)
  @ApiDoc({ summary: 'Aktivasi akun Admin baru: OTP ke No. WA Admin + tetapkan sandi', access: 'publik', status: 204, requirements: ['PD-03', 'TD-21'], errors: ['OTP_INVALID', 'OTP_EXPIRED'] })
  async activate(@Body() dto: AdminActivationDto, @RequestId() rid: string) {
    await this.gov.activate(dto.otpChallengeId, dto.code, dto.newPassword, rid);
  }

  @Get('admin/admins')
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Daftar Admin & izin khusus', access: 'admin', requirements: ['FR-131'], example: [{ id: '0193b7c2-0000-7000-8000-0000000000d1', name: 'Admin Satu', status: 'AKTIF', createdVia: 'BOOTSTRAP', createdAt: '2026-12-14T09:00:00.000Z', activated: true, permissions: ['KELOLA_ADMIN'] }] })
  admins() {
    return this.gov.listAdmins();
  }

  @Get('admin/admin-requests')
  @Auth({ role: 'ADMIN', adminPermission: 'KELOLA_ADMIN' })
  @ApiQuery({ name: 'status', required: false, enum: ['MENUNGGU_PERSETUJUAN', 'DISETUJUI', 'DITOLAK'] })
  @ApiDoc({ summary: 'Daftar permintaan Admin/izin', access: 'admin:KELOLA_ADMIN', example: [{ id: '0193b7c2-0000-7000-8000-0000000000e1', type: 'BERI_IZIN', status: 'MENUNGGU_PERSETUJUAN', permission: 'AKSES_DOKUMEN', requestedBy: { id: '0193…', name: 'Admin Satu' }, target: { id: '0193…', name: 'Admin Dua' }, newAdmin: null, version: 1 }] })
  list(@Query('status') status?: string) {
    return this.gov.listRequests(status);
  }

  @Post('admin/admin-requests')
  @HttpCode(201)
  @Auth({ role: 'ADMIN', adminPermission: 'KELOLA_ADMIN', freshStepUp: true })
  @ApiDoc({ summary: 'Ajukan Admin baru / beri izin / cabut izin / nonaktifkan Admin', access: 'admin:KELOLA_ADMIN + step-up', status: 201, idempotent: true, requirements: ['FR-131', 'T-ADM-01'], example: { id: '0193b7c2-0000-7000-8000-0000000000e1', type: 'BERI_IZIN', status: 'MENUNGGU_PERSETUJUAN', expiresAt: '2026-12-21T10:00:00.000Z', version: 1 }, errors: ['FORBIDDEN', 'STEP_UP_REQUIRED', 'PERMISSION_REQUIRED', 'NOT_FOUND'] })
  create(@CurrentActor() actor: Actor, @Body() dto: CreateAdminRequestDto, @RequestId() rid: string) {
    return this.gov.createRequest(actor, dto, rid);
  }

  @Post('admin/admin-requests/:id/approve')
  @HttpCode(200)
  @Auth({ role: 'ADMIN', adminPermission: 'KELOLA_ADMIN', freshStepUp: true })
  @ApiDoc({ summary: 'Setujui permintaan (Admin berbeda dari pengaju)', access: 'admin:KELOLA_ADMIN + step-up', idempotent: true, requirements: ['T-ADM-02'], example: { id: '0193…', status: 'DISETUJUI', createdAdmin: null }, errors: ['ALREADY_DECIDED', 'FORBIDDEN', 'MIN_ADMINS_REQUIRED', 'DEADLINE_PASSED', 'CONFLICT_OF_INTEREST'] })
  approve(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Req() req: AppRequest, @RequestId() rid: string) {
    return this.gov.decide(actor, id, true, req.ip ?? 'unknown', rid);
  }

  @Post('admin/admin-requests/:id/reject')
  @HttpCode(200)
  @Auth({ role: 'ADMIN', adminPermission: 'KELOLA_ADMIN', freshStepUp: true })
  @ApiDoc({ summary: 'Tolak permintaan', access: 'admin:KELOLA_ADMIN + step-up', idempotent: true, example: { id: '0193…', status: 'DITOLAK', createdAdmin: null }, errors: ['ALREADY_DECIDED', 'FORBIDDEN'] })
  reject(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Req() req: AppRequest, @RequestId() rid: string) {
    return this.gov.decide(actor, id, false, req.ip ?? 'unknown', rid);
  }

  @Post('admin/admins/:id/permissions/:perm/revoke-now')
  @HttpCode(200)
  @Auth({ role: 'ADMIN', adminPermission: 'KELOLA_ADMIN', freshStepUp: true })
  @ApiDoc({ summary: 'Cabut izin Admin langsung (mengurangi hak)', access: 'admin:KELOLA_ADMIN + step-up', idempotent: true, example: { adminId: '0193…', permission: 'AKSES_DOKUMEN', revoked: true }, errors: ['MIN_ADMINS_REQUIRED', 'NOT_FOUND'] })
  revokeNow(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Param('perm') perm: string, @Body() dto: RevokeNowDto, @RequestId() rid: string) {
    if (!(ADMIN_PERMISSIONS as readonly string[]).includes(perm)) throw new AppError('VALIDATION_ERROR', undefined, [{ field: 'perm', message: 'izin tidak dikenal' }]);
    return this.gov.revokeNow(actor, id, perm as AdminPermission, dto.reasonCode, rid);
  }

  @Post('admin/conflict-declarations')
  @HttpCode(201)
  @Auth({ role: 'ADMIN' })
  @ApiDoc({ summary: 'Deklarasi keterkaitan (konflik kepentingan BR-29)', access: 'admin', status: 201, idempotent: true, requirements: ['BR-29'], example: { id: '0193…', subjectType: 'ORGANISASI', subjectId: '0193…', declaredAt: '2026-12-14T10:00:00.000Z' } })
  declare(@CurrentActor() actor: Actor, @Body() dto: ConflictDeclarationDto, @RequestId() rid: string) {
    return this.gov.declareConflict(actor, dto.subjectType, dto.subjectId, rid);
  }
}
