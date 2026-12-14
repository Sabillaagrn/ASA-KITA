import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import type { Env } from './config/env';
import { JsonLogger } from './common/utils/logger';
import type { AppRequest } from './common/request-context';
import { ERROR_CATALOG } from './common/errors/error-catalog';

export const API_PREFIX = 'api/v1';

export async function createApp(env: Env, opts: { logger?: boolean } = {}): Promise<NestExpressApplication> {
  const logger = new JsonLogger(env.LOG_LEVEL);
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(env), {
    logger: opts.logger === false ? false : logger,
    bufferLogs: false,
  });
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use(cookieParser());
  app.enableCors({
    origin: env.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-CSRF-Token', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id', 'Retry-After', 'Idempotent-Replayed'],
  });
  app.useBodyParser('json', { limit: '256kb' });
  app.useBodyParser('raw', { type: ['image/jpeg', 'image/png', 'application/pdf', 'application/octet-stream'], limit: '5mb' });
  app.setGlobalPrefix(API_PREFIX);
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, transformOptions: { enableImplicitConversion: false } }),
  );
  if (opts.logger !== false) {
    app.use((req: AppRequest, res: any, next: () => void) => {
      res.on('finish', () => {
        logger.request({ requestId: req.requestId, method: req.method, path: req.route?.path ?? req.path, status: res.statusCode, ms: Date.now() - (req.startedAt ?? Date.now()) });
      });
      next();
    });
  }
  setupSwagger(app);
  return app;
}

export function buildOpenApi(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('ASA KITA API')
    .setDescription(
      [
        'API backend ASA KITA (Aksi Sosial dan Kemanusiaan Kita) — MVP tanpa donasi uang / payment gateway.',
        '',
        '**Format respons sukses:** `{ success: true, data, meta: { requestId, pagination? } }`',
        '**Format error:** `{ success: false, error: { code, message, details }, meta: { requestId } }`',
        '',
        'Autentikasi: header `Authorization: Bearer <token>` atau cookie `asa_session` + header `X-CSRF-Token` (nilai cookie `asa_csrf`) untuk metode selain GET.',
        'Semua POST terautentikasi wajib header `Idempotency-Key`. Transisi status mengirim `version` objek (409 VERSION_CONFLICT bila berbeda).',
        'Waktu ISO-8601 UTC. Uang = integer rupiah. Skor = string desimal.',
        '',
        'Setiap operasi memuat `x-access` (otorisasi) dan `x-implementation-status` (implemented | partial | mock-only | not-implemented).',
      ].join('\n'),
    )
    .setVersion('0.1.0')
    .addServer('http://localhost:3000', 'Development lokal')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'opaque' }, 'bearer')
    .addCookieAuth('asa_session', { type: 'apiKey', in: 'cookie', name: 'asa_session' }, 'cookie')
    .build();
  const doc = SwaggerModule.createDocument(app, config, { operationIdFactory: (controllerKey, methodKey) => `${controllerKey.replace(/Controller$/, '')}_${methodKey}` });
  doc.components = doc.components ?? {};
  doc.components.schemas = {
    ...(doc.components.schemas ?? {}),
    Meta: {
      type: 'object',
      required: ['requestId'],
      properties: {
        requestId: { type: 'string' },
        pagination: { type: 'object', properties: { nextCursor: { type: 'string', nullable: true }, limit: { type: 'integer' } } },
      },
    },
    ErrorResponse: {
      type: 'object',
      required: ['success', 'error', 'meta'],
      properties: {
        success: { type: 'boolean', enum: [false] },
        error: {
          type: 'object',
          required: ['code', 'message'],
          properties: {
            code: { type: 'string', enum: Object.keys(ERROR_CATALOG) },
            message: { type: 'string' },
            details: { description: 'Objek, array per field (VALIDATION_ERROR), atau null' },
          },
        },
        meta: { $ref: '#/components/schemas/Meta' },
      },
    },
  };
  return doc;
}

function setupSwagger(app: INestApplication): void {
  const doc = buildOpenApi(app);
  SwaggerModule.setup('docs', app, doc, { jsonDocumentUrl: 'docs/openapi.json', yamlDocumentUrl: 'docs/openapi.yaml', swaggerOptions: { persistAuthorization: true } });
}
