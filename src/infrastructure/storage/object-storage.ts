/** Port penyimpanan objek (TD-07). Implementasi: lokal (dev) dan S3-compatible. */
export interface ObjectStorage {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
  readonly driver: 'local' | 's3';
}
export const OBJECT_STORAGE = Symbol('OBJECT_STORAGE');
