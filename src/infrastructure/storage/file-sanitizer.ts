/** Deteksi tipe dari magic bytes (bukan dari header klien) dan penghapusan metadata EXIF (FR-115). */
export type SniffedType = 'image/jpeg' | 'image/png' | 'application/pdf';

export function sniffContentType(buf: Buffer): SniffedType | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  return null;
}

/** Hapus segmen APP1 (EXIF/XMP, termasuk GPS) dan COM dari JPEG. Segmen lain dipertahankan. */
export function stripJpegMetadata(buf: Buffer): Buffer {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return buf;
  const out: Buffer[] = [buf.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) break;
    const marker = buf[i + 1];
    if (marker === 0xda) {
      out.push(buf.subarray(i)); // start of scan: sisa berkas
      return Buffer.concat(out);
    }
    const len = buf.readUInt16BE(i + 2);
    const seg = buf.subarray(i, i + 2 + len);
    if (marker !== 0xe1 && marker !== 0xfe) out.push(seg);
    i += 2 + len;
  }
  out.push(buf.subarray(i));
  return Buffer.concat(out);
}

/** Hapus chunk eXIf, tEXt, iTXt, zTXt dari PNG. */
export function stripPngMetadata(buf: Buffer): Buffer {
  const out: Buffer[] = [buf.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= buf.length) {
    const len = buf.readUInt32BE(i);
    const type = buf.subarray(i + 4, i + 8).toString('latin1');
    const chunk = buf.subarray(i, i + 12 + len);
    if (!['eXIf', 'tEXt', 'iTXt', 'zTXt'].includes(type)) out.push(chunk);
    i += 12 + len;
  }
  return Buffer.concat(out);
}

export function stripMetadata(buf: Buffer, type: SniffedType): Buffer {
  if (type === 'image/jpeg') return stripJpegMetadata(buf);
  if (type === 'image/png') return stripPngMetadata(buf);
  return buf;
}
