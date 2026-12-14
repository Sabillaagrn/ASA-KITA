import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module';
import { ShipmentsController } from './shipments.controller';
import { ShipmentsService } from './shipments.service';

@Module({ imports: [FilesModule], controllers: [ShipmentsController], providers: [ShipmentsService], exports: [ShipmentsService] })
export class ShipmentsModule {}
