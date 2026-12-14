import { Controller, Get, HttpCode } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ApiDoc } from '../../common/decorators/api-doc.decorator';
import { Public } from '../../common/decorators/auth.decorator';
import { AppError } from '../../common/errors/app-error';
import { DatabaseService } from '../../database/database.service';
import { sql } from 'kysely';

@ApiTags('00 Health')
@Controller('health')
export class HealthController {
  constructor(private readonly database: DatabaseService) {}

  @Get()
  @Public()
  @HttpCode(200)
  @ApiDoc({
    summary: 'Health check (liveness + koneksi DB + versi migrasi)',
    access: 'publik',
    example: { status: 'ok', database: 'up', migrations: 3, uptimeSeconds: 12, version: '0.1.0' },
    errors: ['SERVICE_UNAVAILABLE'],
  })
  async health() {
    try {
      await this.database.ping();
      const { rows } = await sql<{ n: string }>`select count(*)::text as n from schema_migrations`.execute(this.database.db);
      return { status: 'ok', database: 'up', migrations: Number(rows[0].n), uptimeSeconds: Math.round(process.uptime()), version: process.env.npm_package_version ?? '0.1.0' };
    } catch {
      throw new AppError('SERVICE_UNAVAILABLE', 'Database tidak dapat dihubungi.');
    }
  }
}
