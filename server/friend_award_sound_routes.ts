// GET /api/friend-awards/sounds/:key: stream template-picked alert clips from disk.

import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { isFriendAwardSoundStorageKey } from '../src/sim/friend_award_sound_key';
import { friendAwardSoundStorageDir } from './friend_award_sound_config';
import type { Ctx, RouteDef } from './http/types';

function resolveSoundFile(key: string): string | null {
  if (!isFriendAwardSoundStorageKey(key)) return null;
  const storageDir = friendAwardSoundStorageDir();
  const base = path.resolve(storageDir);
  const resolved = path.resolve(path.join(storageDir, key));
  if (!resolved.startsWith(`${base}${path.sep}`)) return null;
  const file = resolved;
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) return null;
  return resolved;
}

async function soundHandler(ctx: Ctx): Promise<void> {
  const key = typeof ctx.params.key === 'string' ? ctx.params.key : '';
  const file = resolveSoundFile(key);
  if (!file) {
    ctx.res.writeHead(404, { 'Content-Type': 'application/json' });
    ctx.res.end(JSON.stringify({ error: 'not found' }));
    return;
  }
  ctx.res.writeHead(200, {
    'Content-Type': 'audio/mpeg',
    'Cache-Control': 'public, max-age=31536000, immutable',
  });
  await pipeline(fs.createReadStream(file), ctx.res).catch((err) => {
    if ((err as NodeJS.ErrnoException).code !== 'ERR_STREAM_PREMATURE_CLOSE') {
      console.error(`[friend_award_sound] stream failed for ${file}:`, err);
    }
  });
}

export const routes: RouteDef[] = [
  {
    method: 'GET',
    path: '/api/friend-awards/sounds/:key',
    surface: 'api',
    meta: { publicRead: true, envelope: 'binary' },
    handler: soundHandler,
  },
];