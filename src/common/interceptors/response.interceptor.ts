import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, map } from 'rxjs';
import { Paginated } from '../pagination/pagination';
import type { AppRequest } from '../request-context';

/** Format respons sukses tunggal: { success: true, data, meta: { requestId, pagination? } } */
@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest<AppRequest>();
    const res = ctx.switchToHttp().getResponse();
    return next.handle().pipe(
      map((body) => {
        if (res.statusCode === 204) return undefined;
        if (body && typeof body === 'object' && (body as any).__raw) return (body as any).body;
        if (body instanceof Paginated) {
          return {
            success: true,
            data: body.items,
            meta: { requestId: req.requestId, pagination: { nextCursor: body.nextCursor, limit: body.limit }, ...(body.extraMeta ?? {}) },
          };
        }
        return { success: true, data: body ?? null, meta: { requestId: req.requestId } };
      }),
    );
  }
}
