import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module';
import { DonationsController } from './donations.controller';
import { DonationsService } from './donations.service';

@Module({ imports: [FilesModule], controllers: [DonationsController], providers: [DonationsService] })
export class DonationsModule {}
