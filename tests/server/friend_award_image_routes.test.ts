// GET /api/friend-awards/images/:key and the wire helpers that build its URLs.
process.env.DATABASE_URL ||= 'postgres://test:test@127.0.0.1:5433/wocc_award_image_routes';

import { beforeAll, describe, expect, it } from 'vitest';
import { routes } from '../../server/friend_award_image_routes';
import {
  friendAwardImageFields,
  friendAwardImagePath,
  parseFriendAwardImageKey,
} from '../../server/friend_award_image_wire';
import { fakeCtx } from './helpers/fake_ctx';
import type { FakeRes } from './helpers/fake_http';

const SHA = `0123456789abcdef${'9'.repeat(48)}`;
const PNG = Buffer.from('fake-png-bytes');
let queries: unknown[][] = [];

beforeAll(async () => {
  const db = await import('../../server/db');
  (db.pool as unknown as { query: unknown }).query = async (_sql: string, params: unknown[]) => {
    queries.push(params);
    await new Promise((r) => setTimeout(r, 5));
    return { rows: params[0] === 5 ? [{ png: PNG, sha256: SHA }] : [] };
  };
});

async function get(key: string): Promise<FakeRes> {
  const route = routes[0];
  const ctx = fakeCtx({ path: `/api/friend-awards/images/${key}`, params: { key } });
  await route.handler(ctx);
  return ctx.res as unknown as FakeRes;
}

describe('friend award image wire', () => {
  it('builds and parses content-addressed keys', () => {
    expect(friendAwardImagePath(5, SHA)).toBe('/api/friend-awards/images/5-0123456789abcdef.png');
    expect(parseFriendAwardImageKey('5-0123456789abcdef.png')).toEqual({
      templateId: 5,
      shaPrefix: '0123456789abcdef',
    });
    for (const bad of ['0-0123456789abcdef.png', '5-0123.png', '5-0123456789ABCDEF.png', '../5.png', '5-0123456789abcdef.png.exe']) {
      expect(parseFriendAwardImageKey(bad)).toBeNull();
    }
  });

  it('exposes an image only when ready, a pending flag while generating, nothing otherwise', () => {
    expect(friendAwardImageFields({ image_template_id: 5, image_status: 'ready', image_sha256: SHA })).toEqual({
      imageUrl: '/api/friend-awards/images/5-0123456789abcdef.png',
    });
    expect(friendAwardImageFields({ image_template_id: 5, image_status: 'pending', image_sha256: null })).toEqual({
      imagePending: true,
    });
    expect(friendAwardImageFields({ image_template_id: 5, image_status: 'failed', image_sha256: null })).toEqual({});
    expect(friendAwardImageFields({ image_template_id: 5, image_status: 'none', image_sha256: null })).toEqual({});
    expect(friendAwardImageFields({})).toEqual({});
  });
});

describe('GET /api/friend-awards/images/:key', () => {
  it('serves the stored PNG with immutable caching and nosniff', async () => {
    queries = [];
    const res = await get('5-0123456789abcdef.png');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-length']).toBe(String(PNG.length));
  });

  it('404s a guessed or stale checksum prefix and unknown templates, without caching', async () => {
    const stale = await get('5-ffffffffffffffff.png');
    expect(stale.statusCode).toBe(404);
    expect(stale.headers['cache-control']).toBe('no-store');
    expect((await get('6-0123456789abcdef.png')).statusCode).toBe(404);
    expect((await get('not-a-key')).statusCode).toBe(404);
  });

  it('reads each image from the database once for a burst of views', async () => {
    queries = [];
    await Promise.all([get('7-0123456789abcdef.png'), get('7-0123456789abcdef.png'), get('7-0123456789abcdef.png')]);
    expect(queries.length).toBe(1);
  });

  it('is a public read with a binary envelope', () => {
    expect(routes[0]).toMatchObject({
      method: 'GET',
      path: '/api/friend-awards/images/:key',
      meta: { publicRead: true, envelope: 'binary' },
    });
  });
});
