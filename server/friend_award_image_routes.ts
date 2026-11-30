// GET /api/friend-awards/images/:key: serve a generated award image from Postgres.
// The key is `<templateId>-<sha256 prefix>.png`; a stale or guessed prefix is a 404.

import type { Pool } from 'pg';
import { getTemplateAwardImage } from './award_image_requests_db';
import { parseFriendAwardImageKey } from './friend_award_image_wire';
import type { Ctx, RouteDef } from './http/types';
import { REALM } from './realm';

type Loaded = { png: Buffer; sha256: string } | null;

// Images are immutable once stored, so a small LRU plus single-flight keeps a burst of
// first views (a reveal shown to a whole party) to one database read per image.
const CACHE_MAX_ENTRIES = 24;
const cache = new Map<number, { png: Buffer; sha256: string }>();
const inflight = new Map<number, Promise<Loaded>>();

async function loadImage(templateId: number): Promise<Loaded> {
  const hit = cache.get(templateId);
  if (hit) {
    cache.delete(templateId);
    cache.set(templateId, hit);
    return hit;
  }
  const pending = inflight.get(templateId);
  if (pending) return pending;
  const p = (async () => {
    const db = await import('./db');
    const row = await getTemplateAwardImage(db.pool as Pool, REALM, templateId);
    if (row) {
      cache.set(templateId, row);
      while (cache.size > CACHE_MAX_ENTRIES) {
        const oldest = cache.keys().next().value as number;
        cache.delete(oldest);
      }
    }
    return row;
  })().finally(() => inflight.delete(templateId));
  inflight.set(templateId, p);
  return p;
}

function notFound(ctx: Ctx): void {
  ctx.res.writeHead(404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  ctx.res.end(JSON.stringify({ error: 'not found' }));
}

async function imageHandler(ctx: Ctx): Promise<void> {
  const key = typeof ctx.params.key === 'string' ? ctx.params.key : '';
  const parsed = parseFriendAwardImageKey(key);
  if (!parsed) return notFound(ctx);
  const image = await loadImage(parsed.templateId);
  if (!image || !image.sha256.startsWith(parsed.shaPrefix)) return notFound(ctx);
  ctx.res.writeHead(200, {
    'Content-Type': 'image/png',
    'Content-Length': String(image.png.length),
    'Cache-Control': 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
  });
  ctx.res.end(image.png);
}

export const routes: RouteDef[] = [
  {
    method: 'GET',
    path: '/api/friend-awards/images/:key',
    surface: 'api',
    meta: { publicRead: true, envelope: 'binary' },
    handler: imageHandler,
  },
];
