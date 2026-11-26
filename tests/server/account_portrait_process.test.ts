import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_PORTRAIT_OUTPUT_SIZE,
  normalizeAccountPortraitImage,
} from '../../server/account_portrait_process';
import { parsePngInfo } from '../../server/http_util';

describe('normalizeAccountPortraitImage', () => {
  it('resizes a large JPEG to a square PNG', async () => {
    const jpeg = await sharp({
      create: { width: 800, height: 600, channels: 3, background: '#336699' },
    })
      .jpeg()
      .toBuffer();
    const out = await normalizeAccountPortraitImage(jpeg);
    expect(out).not.toBeNull();
    const info = parsePngInfo(out!);
    expect(info?.width).toBe(ACCOUNT_PORTRAIT_OUTPUT_SIZE);
    expect(info?.height).toBe(ACCOUNT_PORTRAIT_OUTPUT_SIZE);
  });

  it('accepts PNG and rejects junk', async () => {
    const png = await sharp({
      create: { width: 128, height: 128, channels: 3, background: '#cc8844' },
    })
      .png()
      .toBuffer();
    expect(await normalizeAccountPortraitImage(png)).not.toBeNull();
    expect(await normalizeAccountPortraitImage(Buffer.from('not an image'))).toBeNull();
  });
});
