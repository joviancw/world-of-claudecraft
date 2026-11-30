import zlib from 'node:zlib';

/**
 * Structural PNG validation for images received from the Windows service: signature,
 * every chunk CRC, a sane IHDR, contiguous IDAT, IEND last with nothing after it, and
 * the image data actually inflating to exactly the size the header promises (with
 * valid scanline filter bytes). No decoder dependency; pure and synchronous.
 */

export type PngCheck =
  | { ok: true; width: number; height: number }
  | { ok: false; reason: string };

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export const PNG_MAX_DIMENSION = 8192;
const MAX_PIXELS = 40_000_000;

const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const DEPTHS: Record<number, readonly number[]> = {
  0: [1, 2, 4, 8, 16],
  2: [8, 16],
  3: [1, 2, 4, 8],
  4: [8, 16],
  6: [8, 16],
};

const ADAM7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
] as const;

/** Scanline geometry: [rowBytes, rows] per pass (one pass when not interlaced). */
function passes(w: number, h: number, bitsPerPixel: number, interlaced: boolean): Array<[number, number]> {
  const rowBytes = (pw: number) => Math.ceil((pw * bitsPerPixel) / 8);
  if (!interlaced) return [[rowBytes(w), h]];
  const out: Array<[number, number]> = [];
  for (const [x0, y0, dx, dy] of ADAM7) {
    const pw = Math.ceil((w - x0) / dx);
    const ph = Math.ceil((h - y0) / dy);
    if (pw > 0 && ph > 0) out.push([rowBytes(pw), ph]);
  }
  return out;
}

export function validatePng(buf: Buffer): PngCheck {
  if (buf.length < SIGNATURE.length + 12 * 3 || !buf.subarray(0, 8).equals(SIGNATURE)) {
    return { ok: false, reason: 'not_png' };
  }
  let off = 8;
  let width = 0;
  let height = 0;
  let depth = 0;
  let colorType = -1;
  let interlaced = false;
  let sawPlte = false;
  let idatState: 'none' | 'open' | 'closed' = 'none';
  const idat: Buffer[] = [];
  let first = true;
  let ended = false;
  while (off < buf.length) {
    if (off + 12 > buf.length) return { ok: false, reason: 'truncated_chunk' };
    const len = buf.readUInt32BE(off);
    if (len > 0x7fffffff || off + 12 + len > buf.length) return { ok: false, reason: 'truncated_chunk' };
    const typeBuf = buf.subarray(off + 4, off + 8);
    const type = typeBuf.toString('latin1');
    if (!/^[A-Za-z]{4}$/.test(type)) return { ok: false, reason: 'bad_chunk_type' };
    const data = buf.subarray(off + 8, off + 8 + len);
    const crc = buf.readUInt32BE(off + 8 + len);
    if (zlib.crc32(data, zlib.crc32(typeBuf)) !== crc) return { ok: false, reason: 'bad_crc' };
    off += 12 + len;
    if (first) {
      if (type !== 'IHDR' || len !== 13) return { ok: false, reason: 'missing_ihdr' };
      first = false;
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      depth = data[8];
      colorType = data[9];
      if (data[10] !== 0 || data[11] !== 0 || data[12] > 1) return { ok: false, reason: 'bad_ihdr' };
      interlaced = data[12] === 1;
      if (!DEPTHS[colorType]?.includes(depth)) return { ok: false, reason: 'bad_ihdr' };
      if (width < 1 || height < 1 || width > PNG_MAX_DIMENSION || height > PNG_MAX_DIMENSION) {
        return { ok: false, reason: 'bad_dimensions' };
      }
      if (width * height > MAX_PIXELS) return { ok: false, reason: 'bad_dimensions' };
      continue;
    }
    if (type === 'IHDR') return { ok: false, reason: 'duplicate_ihdr' };
    if (type === 'PLTE') sawPlte = true;
    if (type === 'IDAT') {
      if (idatState === 'closed') return { ok: false, reason: 'split_idat' };
      idatState = 'open';
      idat.push(data);
    } else if (idatState === 'open') {
      idatState = 'closed';
    }
    if (type === 'IEND') {
      if (len !== 0) return { ok: false, reason: 'bad_iend' };
      ended = true;
      break;
    }
  }
  if (!ended) return { ok: false, reason: 'missing_iend' };
  if (off !== buf.length) return { ok: false, reason: 'trailing_data' };
  if (idat.length === 0) return { ok: false, reason: 'missing_idat' };
  if (colorType === 3 && !sawPlte) return { ok: false, reason: 'missing_plte' };

  const geometry = passes(width, height, depth * CHANNELS[colorType], interlaced);
  const expected = geometry.reduce((sum, [rowBytes, rows]) => sum + (rowBytes + 1) * rows, 0);
  let raw: Buffer;
  try {
    raw = zlib.inflateSync(Buffer.concat(idat), { maxOutputLength: expected + 1 });
  } catch {
    return { ok: false, reason: 'bad_image_data' };
  }
  if (raw.length !== expected) return { ok: false, reason: 'bad_image_data' };
  let p = 0;
  for (const [rowBytes, rows] of geometry) {
    for (let r = 0; r < rows; r++) {
      if (raw[p] > 4) return { ok: false, reason: 'bad_filter' };
      p += rowBytes + 1;
    }
  }
  return { ok: true, width, height };
}
