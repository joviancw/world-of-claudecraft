// A player's own award clips: upload (or a microphone recording the client sends the
// same way), list mine, delete, and stream one for playback. Every clip is capped at
// 10 seconds by decoding it server-side, labelled in the background, and then
// prioritized by the award sound picker (server/friend_award_sound_job.ts).

import {
  cleanUserSoundName,
  USER_SOUND_MAX_UPLOAD_BYTES,
} from '../src/sim/friend_award_user_sound_rules';
import { accountAndScopeForToken, moderationStatusForAccount, pool } from './db';
import { transcodeUserClip } from './friend_award_user_sound_audio';
import { enqueueUserSoundLabeling } from './friend_award_user_sound_job';
import {
  createFriendAwardUserSoundsStore,
  type FriendAwardUserSoundsStore,
  type UserSoundRow,
} from './friend_award_user_sounds_db';
import { ctxAccountId } from './http/context';
import { createActiveGuard, createReadGuard } from './http/middleware/bearer_active_guard';
import { ASSET_UPLOAD_POLICY, rateLimit } from './http/middleware/rate_limit';
import type { Ctx, RouteDef } from './http/types';
import { contentLengthExceeds, json, readBinaryBody } from './http_util';
import { privateRealmRules } from './private_realm_config';

const DISABLED = { error: 'not available', code: 'custom_award.disabled' } as const;
const TOO_LARGE = { error: 'sound too large', code: 'friend_award.sound_too_large' } as const;
const INVALID = { error: 'invalid sound', code: 'friend_award.sound_invalid' } as const;
const TOO_LONG = { error: 'sound too long', code: 'friend_award.sound_too_long' } as const;
const UNAVAILABLE = { error: 'sound unavailable', code: 'friend_award.sound_unavailable' } as const;
const NOT_FOUND = { error: 'sound not found', code: 'friend_award.sound_not_found' } as const;

export interface UserSoundRoutesRuntime {
  store: FriendAwardUserSoundsStore;
  enabled(): boolean;
  transcode: typeof transcodeUserClip;
  enqueueLabeling(store: FriendAwardUserSoundsStore, id: number): void;
}

let runtime: UserSoundRoutesRuntime | null = null;

/** Install a test runtime (or null to fall back to the real database and ffmpeg). */
export function configureUserSoundRoutes(rt: UserSoundRoutesRuntime | null): void {
  runtime = rt;
}

function useRuntime(): UserSoundRoutesRuntime {
  runtime ??= {
    store: createFriendAwardUserSoundsStore(() => pool),
    enabled: () => privateRealmRules()?.achievements.customAwardsEnabled === true,
    transcode: transcodeUserClip,
    enqueueLabeling: enqueueUserSoundLabeling,
  };
  return runtime;
}

const guardDb = () => ({ accountAndScopeForToken, moderationStatusForAccount });
const activeGuard = createActiveGuard(guardDb);
const readGuard = createReadGuard(guardDb);

export function userSoundAudioPath(id: number): string {
  return `/api/friend-awards/user-sounds/${id}/audio`;
}

function soundJson(row: UserSoundRow) {
  return {
    id: row.id,
    name: row.name,
    seconds: row.seconds,
    labelStatus: row.labelStatus,
    labels: row.labels,
    transcript: row.transcript,
    audioUrl: userSoundAudioPath(row.id),
    createdAt: row.createdAt,
  };
}

function positiveInt(raw: unknown): number | null {
  const n = typeof raw === 'string' && /^[0-9]+$/.test(raw) ? Number(raw) : null;
  return n !== null && Number.isSafeInteger(n) && n > 0 ? n : null;
}

async function uploadHandler(ctx: Ctx): Promise<void> {
  const rt = useRuntime();
  if (!rt.enabled()) {
    json(ctx.res, 404, DISABLED);
    return;
  }
  const req = ctx.req;
  if (contentLengthExceeds(req, USER_SOUND_MAX_UPLOAD_BYTES)) {
    req.socket?.destroy();
    json(ctx.res, 413, TOO_LARGE);
    return;
  }
  let bytes: Buffer;
  try {
    bytes = await readBinaryBody(req, USER_SOUND_MAX_UPLOAD_BYTES);
  } catch {
    json(ctx.res, 400, INVALID);
    return;
  }
  const result = await rt.transcode(bytes);
  if (!result.ok) {
    if (result.reason === 'too_long') json(ctx.res, 400, TOO_LONG);
    else if (result.reason === 'unsupported') json(ctx.res, 400, INVALID);
    else json(ctx.res, 503, UNAVAILABLE);
    return;
  }
  const rawName = ctx.query.name;
  const name = cleanUserSoundName(typeof rawName === 'string' ? rawName : '');
  const accountId = ctxAccountId(ctx);
  const id = await rt.store.insert(accountId, name, result.seconds, result.mp3);
  rt.enqueueLabeling(rt.store, id);
  json(ctx.res, 200, {
    ok: true,
    sound: soundJson({
      id,
      name,
      seconds: result.seconds,
      labelStatus: 'pending',
      labels: [],
      transcript: '',
      createdAt: 0,
    }),
  });
}

async function listHandler(ctx: Ctx): Promise<void> {
  const rt = useRuntime();
  if (!rt.enabled()) {
    json(ctx.res, 404, DISABLED);
    return;
  }
  const rows = await rt.store.listFor(ctxAccountId(ctx));
  json(ctx.res, 200, { sounds: rows.map(soundJson) });
}

async function deleteHandler(ctx: Ctx): Promise<void> {
  const rt = useRuntime();
  if (!rt.enabled()) {
    json(ctx.res, 404, DISABLED);
    return;
  }
  const rawId = ctx.query.id;
  const id = positiveInt(typeof rawId === 'string' ? rawId : undefined);
  if (id === null || !(await rt.store.remove(ctxAccountId(ctx), id))) {
    json(ctx.res, 404, NOT_FOUND);
    return;
  }
  json(ctx.res, 200, { ok: true });
}

/** Rename one of the caller's clips (the name is cleaned the same way as at upload). */
async function renameHandler(ctx: Ctx): Promise<void> {
  const rt = useRuntime();
  if (!rt.enabled()) {
    json(ctx.res, 404, DISABLED);
    return;
  }
  const rawId = ctx.query.id;
  const id = positiveInt(typeof rawId === 'string' ? rawId : undefined);
  const rawName = ctx.query.name;
  const name = cleanUserSoundName(typeof rawName === 'string' ? rawName : '');
  if (id === null || !(await rt.store.rename(ctxAccountId(ctx), id, name))) {
    json(ctx.res, 404, NOT_FOUND);
    return;
  }
  json(ctx.res, 200, { ok: true, name });
}

async function audioHandler(ctx: Ctx): Promise<void> {
  const rt = useRuntime();
  const id = positiveInt(ctx.params.id);
  const mp3 = rt.enabled() && id !== null ? await rt.store.getAudio(id) : null;
  if (!mp3) {
    json(ctx.res, 404, NOT_FOUND);
    return;
  }
  ctx.res.statusCode = 200;
  ctx.res.setHeader('Content-Type', 'audio/mpeg');
  ctx.res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  ctx.res.setHeader('Content-Length', mp3.length);
  ctx.res.end(mp3);
}

export const routes: RouteDef[] = [
  {
    method: 'POST',
    path: '/api/friend-awards/user-sounds',
    surface: 'api',
    meta: { requestBody: 'binary' },
    middleware: [activeGuard, rateLimit(ASSET_UPLOAD_POLICY)],
    handler: uploadHandler,
  },
  {
    method: 'GET',
    path: '/api/friend-awards/user-sounds',
    surface: 'api',
    middleware: [readGuard],
    handler: listHandler,
  },
  {
    method: 'DELETE',
    path: '/api/friend-awards/user-sounds',
    surface: 'api',
    middleware: [activeGuard],
    handler: deleteHandler,
  },
  {
    method: 'PATCH',
    path: '/api/friend-awards/user-sounds',
    surface: 'api',
    middleware: [activeGuard],
    handler: renameHandler,
  },
  {
    method: 'GET',
    path: '/api/friend-awards/user-sounds/:id/audio',
    surface: 'api',
    meta: { publicRead: true, envelope: 'binary' },
    handler: audioHandler,
  },
];
