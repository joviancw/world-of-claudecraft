// Decode a portrait upload (PNG or JPEG), center-crop to a square, store as PNG.

import sharp from 'sharp';

export const ACCOUNT_PORTRAIT_OUTPUT_SIZE = 256;
/** Upload cap before decode (resized PNG stored is much smaller). */
export const MAX_ACCOUNT_PORTRAIT_UPLOAD_BYTES = 4 * 1024 * 1024;
const MIN_INPUT_EDGE = 32;
/** Reject decompression bombs before Sharp allocates. */
const MAX_INPUT_PIXELS = 4096 * 4096;

export async function normalizeAccountPortraitImage(input: Buffer): Promise<Buffer | null> {
  if (input.length === 0) return null;
  try {
    const pipeline = sharp(input, { failOn: 'error', limitInputPixels: MAX_INPUT_PIXELS });
    const meta = await pipeline.metadata();
    const w = meta.width ?? 0;
    const h = meta.height ?? 0;
    if (w < MIN_INPUT_EDGE || h < MIN_INPUT_EDGE) return null;
    const format = meta.format;
    if (format !== 'jpeg' && format !== 'png' && format !== 'webp') return null;

    return await pipeline
      .rotate()
      .resize(ACCOUNT_PORTRAIT_OUTPUT_SIZE, ACCOUNT_PORTRAIT_OUTPUT_SIZE, {
        fit: 'cover',
        position: 'centre',
      })
      .png({ compressionLevel: 9 })
      .toBuffer();
  } catch {
    return null;
  }
}
