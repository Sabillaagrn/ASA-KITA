import { Body, Controller, Delete, Get, HttpCode, Inject, Patch, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ENV, Env } from '../../config/env';
import { ApiDoc } from '../../common/decorators/api-doc.decorator';
import { Auth, CurrentActor, Public, RequestId, SkipIdempotency } from '../../common/decorators/auth.decorator';
import type { Actor, AppRequest } from '../../common/request-context';
import { ActiveRoleDto, ConsentDto, DeletionRequestDto, LoginDto, OtpResendDto, OtpVerifyDto, PasswordResetConfirmDto, PasswordResetRequestDto, PhoneChangeDto, RegisterDto, StepUpDto, UpdateMeDto } from './auth.dto';
import { AuthService } from './auth.service';
import { AccountDeletionService } from './account-deletion.service';
import type { IssuedSession } from './session.service';

const SESSION_EXAMPLE = {
  token: 'sess_Q2xhdWRlLWV4YW1wbGUtdG9rZW4tbm90LXJlYWw',
  csrfToken: 'csrf_example_token',
  expiresAt: '2027-01-13T10:00:00.000Z',
  roles: ['DONATUR'],
  activeRole: 'DONATUR',
  stepUpRequired: false,
  stepUpChallengeId: null,
};

@ApiTags('01 Authentication')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private setCookies(res: Response, s: IssuedSession): void {
    const base = { secure: this.env.COOKIE_SECURE, sameSite: 'strict' as const, path: '/', expires: s.expiresAt };
    res.cookie(this.env.SESSION_COOKIE_NAME, s.token, { ...base, httpOnly: true });
    res.cookie('asa_csrf', s.csrfToken, { ...base, httpOnly: false });
  }

  @Post('register')
  @Public()
  @HttpCode(202)
  @ApiDoc({
    summary: 'Registrasi akun (No. WA + sandi), kirim OTP WhatsApp',
    access: 'publik',
    status: 202,
    requirements: ['FR-002', 'FR-008', 'FR-009', 'FR-061', 'T-ACC-01'],
    example: { otpChallengeId: '0193b7c2-0000-7000-8000-000000000001', expiresAt: '2026-12-14T10:05:00.000Z', resendAvailableAt: '2026-12-14T10:00:45.000Z', digits: 4, maskedPhone: '+6281****890' },
    errors: ['DUPLICATE', 'RATE_LIMITED'],
  })
  register(@Body() dto: RegisterDto, @Req() req: AppRequest, @RequestId() rid: string) {
    return this.auth.register(dto, req.ip ?? 'unknown', rid);
  }

  @Post('otp/verify')
  @Public()
  @HttpCode(200)
  @ApiDoc({ summary: 'Verifikasi OTP registrasi → akun AKTIF + sesi baru', access: 'publik', requirements: ['FR-061', 'T-ACC-02'], example: { ...SESSION_EXAMPLE, roles: [], activeRole: null }, errors: ['OTP_INVALID', 'OTP_EXPIRED', 'ACCOUNT_LOCKED', 'ALREADY_DECIDED'] })
  async verify(@Body() dto: OtpVerifyDto, @Res({ passthrough: true }) res: Response, @RequestId() rid: string) {
    const r = await this.auth.verifyOtp(dto.otpChallengeId, dto.code, rid);
    this.setCookies(res, r);
    return r;
  }

  @Post('otp/resend')
  @Public()
  @HttpCode(202)
  @ApiDoc({ summary: 'Kirim ulang OTP (≥ 45 detik)', access: 'publik', status: 202, example: { otpChallengeId: '0193b7c2-0000-7000-8000-000000000002', expiresAt: '2026-12-14T10:06:00.000Z', resendAvailableAt: '2026-12-14T10:01:45.000Z', digits: 4 }, errors: ['RATE_LIMITED', 'NOT_FOUND'] })
  resend(@Body() dto: OtpResendDto, @Req() req: AppRequest) {
    return this.auth.resendOtp(dto.otpChallengeId, req.ip ?? 'unknown');
  }

  @Post('login')
  @Public()
  @HttpCode(200)
  @ApiDoc({
    summary: 'Login No. WA + kata sandi',
    description: 'Mengembalikan token sesi (Bearer) dan juga memasang cookie HttpOnly `asa_session` + cookie `asa_csrf`. Admin: `stepUpRequired=true` → panggil POST /auth/step-up dengan `stepUpChallengeId`. RD-15: email TIDAK dipakai untuk login (Figma menampilkan opsi email — gap desain).',
    access: 'publik',
    requirements: ['FR-003', 'FR-137', 'T-ACC-03'],
    example: SESSION_EXAMPLE,
    errors: ['INVALID_CREDENTIALS', 'ACCOUNT_LOCKED', 'FORBIDDEN', 'RATE_LIMITED'],
  })
  async login(@Body() dto: LoginDto, @Req() req: AppRequest, @Res({ passthrough: true }) res: Response, @RequestId() rid: string) {
    const r = await this.auth.login(dto, req.ip ?? 'unknown', rid);
    this.setCookies(res, r);
    return r;
  }

  @Post('logout')
  @HttpCode(204)
  @SkipIdempotency()
  @Auth({ allowPendingStepUp: true })
  @ApiDoc({ summary: 'Logout (cabut sesi ini)', access: 'akun', status: 204 })
  async logout(@CurrentActor() actor: Actor, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(actor);
    res.clearCookie(this.env.SESSION_COOKIE_NAME, { path: '/' });
    res.clearCookie('asa_csrf', { path: '/' });
  }

  @Post('password-reset/request')
  @Public()
  @HttpCode(202)
  @ApiDoc({ summary: 'Minta OTP reset sandi (respons selalu sama)', access: 'publik', status: 202, requirements: ['FR-004'], example: { otpChallengeId: '0193b7c2-0000-7000-8000-000000000003', expiresAt: '2026-12-14T10:05:00.000Z', resendAvailableAt: '2026-12-14T10:00:45.000Z' }, errors: ['RATE_LIMITED'] })
  resetRequest(@Body() dto: PasswordResetRequestDto, @Req() req: AppRequest) {
    return this.auth.passwordResetRequest(dto.phone, req.ip ?? 'unknown');
  }

  @Post('password-reset/confirm')
  @Public()
  @HttpCode(204)
  @ApiDoc({ summary: 'Konfirmasi reset sandi dengan OTP; semua sesi dicabut', access: 'publik', status: 204, requirements: ['FR-004'], errors: ['OTP_INVALID', 'OTP_EXPIRED', 'ACCOUNT_LOCKED'] })
  async resetConfirm(@Body() dto: PasswordResetConfirmDto, @RequestId() rid: string) {
    await this.auth.passwordResetConfirm(dto.otpChallengeId, dto.code, dto.newPassword, rid);
  }

  @Post('step-up/request')
  @HttpCode(202)
  @SkipIdempotency()
  @Auth({ allowPendingStepUp: true })
  @ApiDoc({ summary: 'Minta OTP step-up (Admin / alih CP Utama)', access: 'akun', status: 202, requirements: ['PD-02', 'TD-18'], example: { otpChallengeId: '0193b7c2-0000-7000-8000-000000000004', expiresAt: '2026-12-14T10:05:00.000Z', resendAvailableAt: '2026-12-14T10:00:45.000Z', digits: 4 }, errors: ['RATE_LIMITED'] })
  stepUpRequest(@CurrentActor() actor: Actor, @Req() req: AppRequest) {
    return this.auth.stepUpRequest(actor, req.ip ?? 'unknown');
  }

  @Post('step-up')
  @HttpCode(200)
  @SkipIdempotency()
  @Auth({ allowPendingStepUp: true })
  @ApiDoc({ summary: 'Verifikasi OTP step-up; token sesi DIROTASI (pakai token baru)', access: 'akun', requirements: ['PD-02'], example: { ...SESSION_EXAMPLE, stepUpAt: '2026-12-14T10:01:00.000Z' }, errors: ['OTP_INVALID', 'OTP_EXPIRED', 'ACCOUNT_LOCKED'] })
  async stepUp(@CurrentActor() actor: Actor, @Body() dto: StepUpDto, @Res({ passthrough: true }) res: Response, @RequestId() rid: string) {
    const r = await this.auth.stepUp(actor, dto.otpChallengeId, dto.code, rid);
    this.setCookies(res, r);
    return r;
  }
}

@ApiTags('02 Account')
@Controller('me')
export class MeController {
  constructor(
    private readonly auth: AuthService,
    private readonly deletion: AccountDeletionService,
  ) {}

  @Get()
  @Auth({ allowPendingStepUp: true })
  @ApiDoc({
    summary: 'Profil saya, peran, izin efektif',
    access: 'akun',
    requirements: ['FR-132', 'FR-070'],
    example: {
      id: '0193b7c2-0000-7000-8000-0000000000a1', name: 'Siti Aminah', phone: '+6281234567890', email: null, accountType: 'USER', status: 'AKTIF',
      district: { id: 'DEV-CIBIRU', name: 'Cibiru' }, textScale: 100, deletionScheduledFor: null, createdAt: '2026-12-14T10:00:00.000Z', version: 2,
      roles: ['DONATUR', 'CP'], activeRole: 'DONATUR', stepUpSatisfied: true,
      donor: { verificationStatus: 'TERVERIFIKASI', isAnonymous: true, displayName: null },
      cpMembership: { id: '0193b7c2-0000-7000-8000-0000000000b1', role: 'OPERATIONAL', status: 'TERVERIFIKASI', permissions: ['KELOLA_PENERIMAAN'], organization: { id: '0193b7c2-0000-7000-8000-0000000000c1', name: 'Posko Peduli RW 05', status: 'TERVERIFIKASI' } },
      admin: null, consent: { version: '2026-12-v1', acceptedAt: '2026-12-14T10:00:00.000Z', currentVersion: '2026-12-v1' },
    },
  })
  me(@CurrentActor() actor: Actor) {
    return this.auth.me(actor);
  }

  @Patch()
  @Auth()
  @ApiDoc({ summary: 'Ubah nama, kecamatan, skala teks, email', access: 'akun', requirements: ['FR-070', 'FR-010'], example: { updated: ['name', 'text_scale'] } })
  update(@CurrentActor() actor: Actor, @Body() dto: UpdateMeDto, @RequestId() rid: string) {
    return this.auth.updateMe(actor, dto, rid);
  }

  @Post('active-role')
  @HttpCode(200)
  @SkipIdempotency()
  @Auth({ allowPendingStepUp: true })
  @ApiDoc({ summary: 'Ganti peran aktif sesi (Donatur ⇄ CP)', access: 'akun', requirements: ['FR-132'], example: { activeRole: 'CP', roles: ['DONATUR', 'CP'] }, errors: ['FORBIDDEN'] })
  activeRole(@CurrentActor() actor: Actor, @Body() dto: ActiveRoleDto) {
    return this.auth.setActiveRole(actor, dto.role);
  }

  @Get('consents')
  @Auth()
  @ApiDoc({ summary: 'Riwayat persetujuan pemrosesan data', access: 'akun', requirements: ['FR-009'], example: { currentVersion: '2026-12-v1', accepted: [{ version: '2026-12-v1', acceptedAt: '2026-12-14T10:00:00.000Z' }] } })
  consents(@CurrentActor() actor: Actor) {
    return this.auth.consents(actor);
  }

  @Post('consents')
  @HttpCode(204)
  @Auth()
  @ApiDoc({ summary: 'Setujui versi persetujuan baru', access: 'akun', status: 204, idempotent: true })
  async acceptConsent(@CurrentActor() actor: Actor, @Body() dto: ConsentDto, @RequestId() rid: string) {
    await this.auth.acceptConsent(actor, dto.version, rid);
  }

  @Post('phone-change')
  @HttpCode(202)
  @Auth()
  @ApiDoc({ summary: 'Minta ganti No. WA (OTP ke nomor baru)', access: 'akun', status: 202, idempotent: true, requirements: ['FR-070'], example: { otpChallengeId: '0193b7c2-0000-7000-8000-000000000005', expiresAt: '2026-12-14T10:05:00.000Z', maskedPhone: '+6281****000' }, errors: ['DUPLICATE', 'RATE_LIMITED'] })
  phoneChange(@CurrentActor() actor: Actor, @Body() dto: PhoneChangeDto, @Req() req: AppRequest) {
    return this.auth.phoneChangeRequest(actor, dto.newPhone, req.ip ?? 'unknown');
  }

  @Post('phone-change/confirm')
  @HttpCode(204)
  @Auth()
  @ApiDoc({ summary: 'Konfirmasi ganti No. WA; sesi lain dicabut', access: 'akun', status: 204, idempotent: true, errors: ['OTP_INVALID', 'OTP_EXPIRED'] })
  async phoneChangeConfirm(@CurrentActor() actor: Actor, @Body() dto: OtpVerifyDto, @RequestId() rid: string) {
    await this.auth.phoneChangeConfirm(actor, dto.otpChallengeId, dto.code, rid);
  }

  @Get('file-access-history')
  @Auth()
  @ApiDoc({ summary: 'Riwayat akses berkas milik saya (tanpa identitas Admin)', access: 'akun', requirements: ['FR-069'], example: [{ at: '2026-12-14T11:00:00.000Z', accessorRole: 'Admin', purposeCategory: 'VERIFIKASI', fileKind: 'KTP' }] })
  fileAccessHistory(@CurrentActor() actor: Actor) {
    return this.auth.fileAccessHistory(actor);
  }

  @Post('deletion-request')
  @HttpCode(202)
  @Auth()
  @ApiDoc({
    summary: 'Ajukan hapus akun (dijadwalkan TO-09 = 72 jam)',
    access: 'akun (bukan Admin)',
    status: 202,
    idempotent: true,
    requirements: ['FR-068', 'T-ACC-07', 'BR-28'],
    example: { status: 'DALAM_PENGHAPUSAN', scheduledFor: '2026-12-17T10:00:00.000Z' },
    errors: ['ACTIVE_TRANSACTIONS', 'PRIMARY_CP_TRANSFER_REQUIRED', 'LEGAL_HOLD_ACTIVE', 'FORBIDDEN'],
  })
  requestDeletion(@CurrentActor() actor: Actor, @Body() _dto: DeletionRequestDto, @RequestId() rid: string) {
    return this.deletion.request(actor, rid);
  }

  @Delete('deletion-request')
  @HttpCode(204)
  @Auth()
  @ApiDoc({ summary: 'Batalkan permintaan hapus akun', access: 'akun', status: 204, requirements: ['T-ACC-09'], errors: ['TRANSITION_NOT_ALLOWED'] })
  async cancelDeletion(@CurrentActor() actor: Actor, @RequestId() rid: string) {
    await this.deletion.cancel(actor, rid);
  }
}
