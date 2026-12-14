import { ERROR_CATALOG, ErrorCode } from './error-catalog';

export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message?: string,
    readonly details?: unknown,
    readonly headers?: Record<string, string>,
  ) {
    super(message ?? ERROR_CATALOG[code].message);
    this.status = ERROR_CATALOG[code].status;
  }
}

export const notFound = (what = 'Data'): AppError => new AppError('NOT_FOUND', `${what} tidak ditemukan.`);
export const forbidden = (msg?: string): AppError => new AppError('FORBIDDEN', msg);
export const transitionNotAllowed = (currentStatus: string, transition: string, msg?: string): AppError =>
  new AppError('TRANSITION_NOT_ALLOWED', msg, { currentStatus, transition });
export const versionConflict = (current: number): AppError => new AppError('VERSION_CONFLICT', undefined, { currentVersion: current });
