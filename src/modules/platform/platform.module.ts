import { Global, Module } from '@nestjs/common';
import { ENV, Env } from '../../config/env';
import { Clock } from '../../infrastructure/clock/clock';
import { CryptoService } from '../../infrastructure/crypto/crypto.service';
import { LocalObjectStorage } from '../../infrastructure/storage/local-storage';
import { OBJECT_STORAGE } from '../../infrastructure/storage/object-storage';
import { S3ObjectStorage } from '../../infrastructure/storage/s3-storage';
import { MESSAGE_SENDER, MockMessageSender } from '../../infrastructure/whatsapp/message-sender';
import { AuditService } from '../audit/audit.service';
import { BusinessConfigService } from './business-config.service';
import { OutboxService } from './outbox.service';
import { RateLimitService } from './rate-limit.service';
import { TransitionsService } from './transitions.service';

@Global()
@Module({
  providers: [
    Clock,
    CryptoService,
    AuditService,
    TransitionsService,
    OutboxService,
    BusinessConfigService,
    RateLimitService,
    {
      provide: OBJECT_STORAGE,
      inject: [ENV],
      useFactory: (env: Env) => (env.STORAGE_DRIVER === 's3' ? new S3ObjectStorage(env) : new LocalObjectStorage(env.STORAGE_LOCAL_DIR)),
    },
    {
      provide: MESSAGE_SENDER,
      inject: [ENV],
      useFactory: (env: Env) => new MockMessageSender(env.NODE_ENV === 'development'),
    },
  ],
  exports: [Clock, CryptoService, AuditService, TransitionsService, OutboxService, BusinessConfigService, RateLimitService, OBJECT_STORAGE, MESSAGE_SENDER],
})
export class PlatformModule {}
