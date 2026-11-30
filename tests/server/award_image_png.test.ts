import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { validatePng } from '../../server/award_image_png';
import { chunk, makePng } from './helpers/award_image_png';

const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function ihdr(w: number, h: number, depth = 8, color = 2, interlace = 0): Buffer {
  const b = Buffer.alloc(13);
  b.writeUInt32BE(w, 0);
  b.writeUInt32BE(h, 4);
  b[8] = depth;
  b[9] = color;
  b[12] = interlace;
  return chunk('IHDR', b);
}

const rgbRows = (w: number, h: number, filter = 0) =>
  Buffer.concat(Array.from({ length: h }, () => Buffer.concat([Buffer.from([filter]), Buffer.alloc(w * 3, 9)])));

describe('validatePng', () => {
  it('accepts a well-formed PNG and reports its dimensions', () => {
    expect(validatePng(makePng(48, 64))).toEqual({ ok: true, width: 48, height: 64 });
  });

  it('rejects non-PNG bytes and a bad signature', () => {
    expect(validatePng(Buffer.from('<html>not an image</html>'.repeat(4)))).toMatchObject({ reason: 'not_png' });
    const png = makePng(4, 6);
    png[1] = 0x51;
    expect(validatePng(png)).toMatchObject({ ok: false, reason: 'not_png' });
  });

  it('rejects a corrupted chunk (CRC) and truncation', () => {
    const png = makePng(8, 12);
    png[45] ^= 0xff; // inside the IDAT data (signature 8 + IHDR 25 + IDAT header 8)
    expect(validatePng(png)).toMatchObject({ ok: false, reason: 'bad_crc' });
    expect(validatePng(makePng(8, 12).subarray(0, 60))).toMatchObject({ ok: false });
  });

  it('rejects trailing data and a missing IEND', () => {
    expect(validatePng(Buffer.concat([makePng(4, 6), Buffer.from('junk')]))).toMatchObject({ ok: false });
    const noEnd = Buffer.concat([SIG, ihdr(2, 3), chunk('IDAT', zlib.deflateSync(rgbRows(2, 3)))]);
    expect(validatePng(noEnd)).toMatchObject({ ok: false, reason: 'missing_iend' });
  });

  it('rejects image data that does not match the header', () => {
    const short = Buffer.concat([
      SIG,
      ihdr(4, 6),
      chunk('IDAT', zlib.deflateSync(rgbRows(4, 5))),
      chunk('IEND', Buffer.alloc(0)),
    ]);
    expect(validatePng(short)).toMatchObject({ ok: false, reason: 'bad_image_data' });
    const notZlib = Buffer.concat([SIG, ihdr(4, 6), chunk('IDAT', Buffer.alloc(30, 7)), chunk('IEND', Buffer.alloc(0))]);
    expect(validatePng(notZlib)).toMatchObject({ ok: false, reason: 'bad_image_data' });
  });

  it('rejects invalid filter bytes, a bad header, and missing palette', () => {
    const badFilter = Buffer.concat([
      SIG,
      ihdr(2, 2),
      chunk('IDAT', zlib.deflateSync(rgbRows(2, 2, 9))),
      chunk('IEND', Buffer.alloc(0)),
    ]);
    expect(validatePng(badFilter)).toMatchObject({ ok: false, reason: 'bad_filter' });
    const badDepth = Buffer.concat([SIG, ihdr(2, 2, 3), chunk('IDAT', zlib.deflateSync(rgbRows(2, 2))), chunk('IEND', Buffer.alloc(0))]);
    expect(validatePng(badDepth)).toMatchObject({ ok: false, reason: 'bad_ihdr' });
    const paletted = Buffer.concat([
      SIG,
      ihdr(2, 2, 8, 3),
      chunk('IDAT', zlib.deflateSync(Buffer.from([0, 1, 1, 0, 1, 1]))),
      chunk('IEND', Buffer.alloc(0)),
    ]);
    expect(validatePng(paletted)).toMatchObject({ ok: false, reason: 'missing_plte' });
  });

  it('rejects oversized dimensions before inflating anything', () => {
    const huge = Buffer.concat([SIG, ihdr(9000, 9000), chunk('IDAT', Buffer.alloc(8)), chunk('IEND', Buffer.alloc(0))]);
    expect(validatePng(huge)).toMatchObject({ ok: false, reason: 'bad_dimensions' });
  });

  it('caps inflation so a decompression bomb is rejected', () => {
    const bomb = Buffer.concat([
      SIG,
      ihdr(4, 4),
      chunk('IDAT', zlib.deflateSync(Buffer.alloc(50 * 1024 * 1024))),
      chunk('IEND', Buffer.alloc(0)),
    ]);
    expect(validatePng(bomb)).toMatchObject({ ok: false, reason: 'bad_image_data' });
  });
});
