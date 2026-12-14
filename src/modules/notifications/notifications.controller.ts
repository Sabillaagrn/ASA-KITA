import { Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';
import { ApiDoc } from '../../common/decorators/api-doc.decorator';
import { Auth, CurrentActor } from '../../common/decorators/auth.decorator';
import { PageQuery } from '../../common/pagination/pagination';
import type { Actor } from '../../common/request-context';
import { NotificationsService } from './notifications.service';

export class NotificationsQuery extends PageQuery {
  @ApiPropertyOptional({ description: 'Hanya yang belum dibaca' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  unreadOnly?: boolean;
}

const EX = { id: '0193b7c2-0000-7000-8000-0000000000f1', eventCode: 'QUOTE_PROPOSED', title: 'Perlu persetujuan ongkir', body: 'Ongkir Rp25.000 menunggu persetujuan Anda.', link: { type: 'SHIPMENT', id: '0193b7c2-0000-7000-8000-0000000000e1' }, readAt: null, createdAt: '2026-12-14T08:00:00.000Z' };

@ApiTags('12 Notifikasi')
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @Auth({ allowPendingStepUp: true })
  @ApiDoc({ summary: 'Notifikasi dalam aplikasi milik saya (terbaru dulu)', description: 'Jumlah belum dibaca ada di `meta.unreadCount`. Isi notifikasi untuk CP dibuat oleh presenter yang tidak memuat identitas Donatur.', access: 'akun', paginated: true, requirements: ['FR-019'], example: [EX] })
  list(@CurrentActor() actor: Actor, @Query() q: NotificationsQuery) {
    return this.notifications.list(actor, q);
  }

  @Post(':id/read')
  @HttpCode(200)
  @Auth({ allowPendingStepUp: true })
  @ApiDoc({ summary: 'Tandai notifikasi dibaca (idempoten)', access: 'akun (hanya milik sendiri)', idempotent: true, requirements: ['FR-019'], example: { id: EX.id, readAt: '2026-12-14T08:05:00.000Z' }, errors: ['NOT_FOUND'] })
  read(@CurrentActor() actor: Actor, @Param('id', ParseUUIDPipe) id: string) {
    return this.notifications.markRead(actor, id);
  }
}

@Module({ controllers: [NotificationsController], providers: [NotificationsService], exports: [NotificationsService] })
export class NotificationsModule {}
