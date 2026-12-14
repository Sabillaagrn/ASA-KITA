import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req, Res } from '@nestjs/common';
import { ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiDoc } from '../../common/decorators/api-doc.decorator';
import { Auth, CurrentActor, Public, RequestId } from '../../common/decorators/auth.decorator';
import type { Actor, AppRequest } from '../../common/request-context';
import { UploadIntentDto, ViewUrlQuery } from './files.dto';
import { FilesService } from './files.service';

@ApiTags('07 Documents & files')
@Controller('files')
export class FilesController {
  constructor(private readonly files: FilesService) {}

  @Post('upload-intents')
  @HttpCode(201)
  @Auth()
  @ApiDoc({
    summary: 'Minta slot unggah berkas',
    description: 'Langkah 1 dari 2. Lalu kirim biner ke `uploadUrl` dengan PUT (Content-Type sesuai). KTP & SURAT_CP dienkripsi envelope di server.',
    access: 'akun (pemilik subjek)',
    status: 201,
    idempotent: true,
    requirements: ['FR-026', 'FR-084', 'FR-085', 'FR-115'],
    example: { fileId: '0193b7c2-0000-7000-8000-0000000000f1', status: 'MENUNGGU_UNGGAH', sensitivity: 'TINGGI', uploadVia: 'API', uploadMethod: 'PUT', uploadUrl: 'http://localhost:3000/api/v1/files/0193b7c2-0000-7000-8000-0000000000f1/content', maxBytes: 5242880, expiresAt: '2026-12-14T10:30:00.000Z' },
    errors: ['FORBIDDEN', 'PERMISSION_REQUIRED', 'NOT_FOUND'],
  })
  intent(@CurrentActor() actor: Actor, @Body() dto: UploadIntentDto) {
    return this.files.createIntent(actor, dto);
  }

  @Put(':id/content')
  @Auth()
  @ApiConsumes('image/jpeg', 'image/png', 'application/pdf')
  @ApiBody({ schema: { type: 'string', format: 'binary' } })
  @ApiDoc({
    summary: 'Unggah isi berkas (biner ≤ 5 MB)',
    description: 'Tipe dicek dari magic bytes. Metadata EXIF/GPS dihapus dari JPEG/PNG.',
    access: 'akun (pemilik berkas)',
    example: { fileId: '0193b7c2-0000-7000-8000-0000000000f1', status: 'AKTIF', sizeBytes: 182044, contentType: 'image/jpeg', metadataStripped: true },
    errors: ['PAYLOAD_TOO_LARGE', 'UNSUPPORTED_MEDIA_TYPE', 'NOT_FOUND', 'TRANSITION_NOT_ALLOWED'],
  })
  upload(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Req() req: AppRequest, @RequestId() rid: string) {
    return this.files.uploadContent(actor, id, req.body, rid);
  }

  @Get(':id/view-url')
  @Auth()
  @ApiDoc({
    summary: 'URL lihat sementara (5 menit, TO-12); setiap akses diaudit',
    description: 'Admin wajib `purposeCode`; untuk KTP/SURAT_CP juga `purposeText` dan izin AKSES_DOKUMEN. Watermark pratinjau Admin BELUM diimplementasi (partial).',
    access: 'pemilik / admin:AKSES_DOKUMEN (TINGGI) / admin (SEDANG) / cp terkait (bukti kirim/terima)',
    implStatus: 'partial',
    requirements: ['FR-026', 'FR-072', 'BR-26', 'TO-12'],
    example: { url: 'http://localhost:3000/api/v1/files/blob/eyJmIjoi...sig', expiresAt: '2026-12-14T10:05:00.000Z', contentType: 'image/jpeg', watermarked: false },
    errors: ['NOT_FOUND', 'PERMISSION_REQUIRED'],
  })
  viewUrl(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string, @Query() q: ViewUrlQuery, @RequestId() rid: string) {
    return this.files.viewUrl(actor, id, q, rid);
  }

  @Get('blob/:token')
  @Public()
  @ApiDoc({ summary: 'Isi berkas via URL bertanda tangan (inline, no-store)', access: 'publik (token sementara)', example: null, errors: ['URL_EXPIRED', 'NOT_FOUND'] })
  async blob(@Param('token') token: string, @Res() res: Response) {
    const { body, contentType } = await this.files.readBlob(token);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).end(body);
  }
}
