import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module';
import { AidRequestsController } from './aid-requests.controller';
import { AidRequestsService } from './aid-requests.service';

@Module({ imports: [FilesModule], controllers: [AidRequestsController], providers: [AidRequestsService], exports: [AidRequestsService] })
export class AidRequestsModule {}
