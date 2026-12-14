import { Body, Controller, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsString, Length } from 'class-validator';
import { sql } from 'kysely';
import { ApiDoc } from '../../common/decorators/api-doc.decorator';
import { Auth, CurrentActor, Public, RequestId } from '../../common/decorators/auth.decorator';
import { AppError, notFound } from '../../common/errors/app-error';
import type { Actor } from '../../common/request-context';
import { DatabaseService } from '../../database/database.service';
import { AuditService, auditActorOf } from '../audit/audit.service';

export class CatalogItemDto {
  @ApiProperty({ example: 'BRG-SELIMUT' }) @IsString() @Length(3, 40) id: string;
  @ApiProperty({ example: 'Selimut' }) @IsString() @Length(2, 100) name: string;
  @ApiProperty({ enum: ['BARANG', 'MAKANAN'] }) @IsIn(['BARANG', 'MAKANAN']) kind: 'BARANG' | 'MAKANAN';
  @ApiProperty({ example: 'Perlengkapan tidur' }) @IsString() @Length(2, 60) category: string;
  @ApiProperty({ example: 'lembar' }) @IsString() @Length(1, 20) unit: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() active?: boolean;
}

export class CourierServiceDto {
  @ApiProperty({ example: 'Kurir Lokal Cibiru' }) @IsString() @Length(2, 100) name: string;
  @ApiProperty({ enum: ['KURIR_LOKAL', 'LAYANAN_DARING', 'RELAWAN'] }) @IsIn(['KURIR_LOKAL', 'LAYANAN_DARING', 'RELAWAN']) type: 'KURIR_LOKAL' | 'LAYANAN_DARING' | 'RELAWAN';
  @ApiProperty({ description: 'Mendukung bayar di tujuan' }) @IsBoolean() supportsCod: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() active?: boolean;
}

@ApiTags('02 Master Data')
@Controller()
export class MasterDataController {
  constructor(private readonly database: DatabaseService, private readonly audit: AuditService) {}

  @Get('master/districts')
  @Public()
  @ApiDoc({ summary: 'Daftar kecamatan (wilayah pilot ditandai isPilot)', access: 'publik', requirements: ['FR-004', 'RD-01'], example: [{ id: 'DEV-CIBIRU', name: 'Cibiru', regency: 'Kota Bandung', centroidLat: '-6.9200000', centroidLng: '107.7200000', isPilot: true }] })
  async districts() {
    const rows = await this.database.db.selectFrom('districts').select(['id', 'name', 'regency', 'centroid_lat', 'centroid_lng', 'is_pilot']).orderBy('name').execute();
    return rows.map((r) => ({ id: r.id, name: r.name, regency: r.regency, centroidLat: r.centroid_lat, centroidLng: r.centroid_lng, isPilot: r.is_pilot }));
  }

  @Get('master/catalog-items')
  @Public()
  @ApiDoc({ summary: 'Katalog item hibah/kebutuhan yang aktif', access: 'publik', requirements: ['FR-070', 'E3'], example: [{ id: 'BRG-SELIMUT', name: 'Selimut', kind: 'BARANG', category: 'Perlengkapan tidur', unit: 'lembar' }] })
  async catalog() {
    return this.database.db.selectFrom('catalog_items').select(['id', 'name', 'kind', 'category', 'unit']).where('active', '=', true).orderBy('kind').orderBy('name').execute();
  }

  @Get('master/org-categories')
  @Public()
  @ApiDoc({ summary: 'Kategori organisasi (RD-16)', access: 'publik', requirements: ['FR-080', 'RD-16'], example: [{ code: 'DAPUR_UMUM_POSKO', label: 'Dapur umum/Posko bencana' }] })
  async categories() {
    return this.database.db.selectFrom('org_categories').select(['code', 'label']).where('active', '=', true).orderBy('label').execute();
  }

  @Get('master/courier-services')
  @Auth()
  @ApiDoc({ summary: 'Layanan kurir (untuk rincian Metode 1 / penawaran Metode 2)', access: 'login', requirements: ['FR-034', 'FR-037'], example: [{ id: '0193…', name: 'Kurir Lokal Cibiru', type: 'KURIR_LOKAL', supportsCod: true }] })
  async couriers() {
    const rows = await this.database.db.selectFrom('courier_services').select(['id', 'name', 'type', 'supports_cod']).where('active', '=', true).orderBy('name').execute();
    return rows.map((r) => ({ id: r.id, name: r.name, type: r.type, supportsCod: r.supports_cod }));
  }

  @Put('admin/master/catalog-items/:id')
  @Auth({ role: 'ADMIN', adminPermission: 'KELOLA_KONFIGURASI' })
  @ApiDoc({ summary: 'Tambah/ubah item katalog (jenis tidak dapat diubah bila sudah dipakai)', access: 'admin + KELOLA_KONFIGURASI', idempotent: true, requirements: ['FR-070'], example: { id: 'BRG-SELIMUT', name: 'Selimut', kind: 'BARANG', category: 'Perlengkapan tidur', unit: 'lembar', active: true }, errors: ['VALIDATION_ERROR', 'BUSINESS_RULE_VIOLATION'] })
  async upsertCatalog(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: CatalogItemDto, @RequestId() rid: string) {
    if (id !== dto.id) throw new AppError('VALIDATION_ERROR', 'ID di path dan body berbeda.');
    return this.database.transaction(async (tx) => {
      const existing = await tx.selectFrom('catalog_items').select(['kind']).where('id', '=', id).forUpdate().executeTakeFirst();
      if (existing && existing.kind !== dto.kind) {
        const used = await sql<{ n: number }>`SELECT (SELECT count(*) FROM donations WHERE catalog_item_id = ${id}) + (SELECT count(*) FROM aid_requests WHERE catalog_item_id = ${id}) AS n`.execute(tx);
        if (Number(used.rows[0].n) > 0) throw new AppError('BUSINESS_RULE_VIOLATION', 'Jenis item yang sudah dipakai tidak dapat diubah.');
      }
      await tx
        .insertInto('catalog_items')
        .values({ id, name: dto.name, kind: dto.kind, category: dto.category, unit: dto.unit, active: dto.active ?? true })
        .onConflict((oc) => oc.column('id').doUpdateSet({ name: dto.name, kind: dto.kind, category: dto.category, unit: dto.unit, active: dto.active ?? true }))
        .execute();
      await this.audit.record(tx, { actor: auditActorOf(actor), action: 'MASTER_DATA_CHANGED', objectType: 'CATALOG_ITEM', objectId: null, reasonCode: id.slice(0, 40), requestId: rid });
      return { ...dto, active: dto.active ?? true };
    });
  }

  @Post('admin/master/courier-services')
  @HttpCode(201)
  @Auth({ role: 'ADMIN', adminPermission: 'KELOLA_KONFIGURASI' })
  @ApiDoc({ summary: 'Tambah layanan kurir', access: 'admin + KELOLA_KONFIGURASI', status: 201, idempotent: true, requirements: ['FR-037'], example: { id: '0193…', name: 'Kurir Lokal Cibiru', type: 'KURIR_LOKAL', supportsCod: true, active: true } })
  async addCourier(@CurrentActor() actor: Actor, @Body() dto: CourierServiceDto, @RequestId() rid: string) {
    return this.database.transaction(async (tx) => {
      const row = await tx.insertInto('courier_services').values({ name: dto.name, type: dto.type, supports_cod: dto.supportsCod, active: dto.active ?? true }).returning('id').executeTakeFirstOrThrow();
      await this.audit.record(tx, { actor: auditActorOf(actor), action: 'MASTER_DATA_CHANGED', objectType: 'COURIER_SERVICE', objectId: row.id, requestId: rid });
      return { id: row.id, ...dto, active: dto.active ?? true };
    });
  }

  @Put('admin/master/courier-services/:id')
  @Auth({ role: 'ADMIN', adminPermission: 'KELOLA_KONFIGURASI' })
  @ApiDoc({ summary: 'Ubah layanan kurir', access: 'admin + KELOLA_KONFIGURASI', idempotent: true, requirements: ['FR-037'], example: { id: '0193…', name: 'Kurir Lokal Cibiru', type: 'KURIR_LOKAL', supportsCod: false, active: true }, errors: ['NOT_FOUND'] })
  async updateCourier(@CurrentActor() actor: Actor, @Param('id') id: string, @Body() dto: CourierServiceDto, @RequestId() rid: string) {
    return this.database.transaction(async (tx) => {
      const r = await tx.updateTable('courier_services').set({ name: dto.name, type: dto.type, supports_cod: dto.supportsCod, active: dto.active ?? true }).where('id', '=', id).returning('id').executeTakeFirst();
      if (!r) throw notFound('Layanan kurir');
      await this.audit.record(tx, { actor: auditActorOf(actor), action: 'MASTER_DATA_CHANGED', objectType: 'COURIER_SERVICE', objectId: id, requestId: rid });
      return { id, ...dto, active: dto.active ?? true };
    });
  }
}
