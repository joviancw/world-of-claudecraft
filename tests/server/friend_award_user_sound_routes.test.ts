// Player-made award clips: server/friend_award_user_sound_routes.ts and its store SQL.
process.env.DATABASE_URL ||= 'postgres://test:test@127.0.0.1:5433/wocc_user_sound_routes';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  configureUserSoundRoutes,
  routes,
  type UserSoundRoutesRuntime,
} from '../../server/friend_award_user_sound_routes';
import {
  DELETE_USER_SOUND_SQL,
  FRIEND_AWARD_USER_SOUNDS_SCHEMA,
  GET_USER_SOUND_AUDIO_SQL,
  LIST_USER_SOUND_PICK_CANDIDATES_SQL,
  LIST_USER_SOUNDS_SQL,
  parseLabels,
  RENAME_USER_SOUND_SQL,
  type UserSoundRow,
} from '../../server/friend_award_user_sounds_db';
import type { Ctx, Method } from '../../server/http/types';
import { fakeCtx } from './helpers/fake_ctx';
import type { FakeRes } from './helpers/fake_http';

const OWNER = 7;
const WAV = Buffer.concat([
  Buffer.from('RIFF', 'latin1'),
  Buffer.alloc(4),
  Buffer.from('WAVE', 'latin1'),
  Buffer.alloc(64),
]);

let enabled = true;
let calls: string[] = [];
let rows: UserSoundRow[] = [];
let transcodeResult: Awaited<ReturnType<UserSoundRoutesRuntime['transcode']>> = {
  ok: true,
  mp3: Buffer.from('mp3-bytes'),
  seconds: 3.2,
};

function runtime(): UserSoundRoutesRuntime {
  return {
    enabled: () => enabled,
    transcode: async () => transcodeResult,
    enqueueLabeling: (_store, id) => {
      calls.push(`label:${id}`);
    },
    store: {
      insert: async (owner, name, seconds, mp3) => {
        calls.push(`insert:${owner}:${name}:${seconds}:${mp3.length}`);
        return 42;
      },
      listFor: async (owner) => {
        calls.push(`list:${owner}`);
        return rows;
      },
      getAudio: async (id) => (id === 42 ? Buffer.from('mp3-bytes') : null),
      setLabels: async () => {},
      remove: async (owner, id) => {
        calls.push(`remove:${owner}:${id}`);
        return owner === OWNER && id === 42;
      },
      rename: async (owner, id, name) => {
        calls.push(`rename:${owner}:${id}:${name}`);
        return owner === OWNER && id === 42;
      },
      listPickCandidates: async () => [],
      listPendingIds: async () => [],
    },
  };
}

beforeEach(() => {
  enabled = true;
  calls = [];
  rows = [];
  transcodeResult = { ok: true, mp3: Buffer.from('mp3-bytes'), seconds: 3.2 };
  configureUserSoundRoutes(runtime());
});
afterEach(() => configureUserSoundRoutes(null));

async function call(
  method: Method,
  path: string,
  init: {
    query?: Record<string, string>;
    params?: Record<string, string>;
    body?: Buffer;
    accountId?: number;
  } = {},
): Promise<{ status: number; res: FakeRes; json: () => Record<string, unknown> }> {
  const route = routes.find((r) => r.method === method && r.path === path);
  if (!route) throw new Error(`missing ${method} ${path}`);
  const ctx: Ctx = fakeCtx({
    method,
    url: path,
    query: init.query,
    params: init.params,
    body: init.body,
    account: { accountId: init.accountId ?? OWNER, scope: 'full' },
  });
  await route.handler(ctx);
  const res = ctx.res as unknown as FakeRes;
  return { status: res.statusCode, res, json: () => JSON.parse(res.body) };
}

describe('POST /api/friend-awards/user-sounds', () => {
  it('stores the re-encoded clip under a cleaned name and queues labelling', async () => {
    const r = await call('POST', '/api/friend-awards/user-sounds', {
      query: { name: '  big \n cheer ' },
      body: WAV,
    });
    expect(r.status).toBe(200);
    expect(calls).toEqual([`insert:${OWNER}:big cheer:3.2:9`, 'label:42']);
    expect(r.json().sound).toMatchObject({
      id: 42,
      name: 'big cheer',
      seconds: 3.2,
      labelStatus: 'pending',
      labels: [],
      audioUrl: '/api/friend-awards/user-sounds/42/audio',
    });
  });

  it('accepts a clip with no name', async () => {
    const r = await call('POST', '/api/friend-awards/user-sounds', { body: WAV });
    expect(r.status).toBe(200);
    expect(calls[0]).toBe(`insert:${OWNER}::3.2:9`);
  });

  it('maps a failed decode to a stable code and stores nothing', async () => {
    transcodeResult = { ok: false, reason: 'unsupported' };
    let r = await call('POST', '/api/friend-awards/user-sounds', { body: WAV });
    expect([r.status, r.json().code]).toEqual([400, 'friend_award.sound_invalid']);
    transcodeResult = { ok: false, reason: 'too_long' };
    r = await call('POST', '/api/friend-awards/user-sounds', { body: WAV });
    expect([r.status, r.json().code]).toEqual([400, 'friend_award.sound_too_long']);
    transcodeResult = { ok: false, reason: 'failed' };
    r = await call('POST', '/api/friend-awards/user-sounds', { body: WAV });
    expect([r.status, r.json().code]).toEqual([503, 'friend_award.sound_unavailable']);
    expect(calls).toEqual([]);
  });

  it('answers 404 when custom awards are off', async () => {
    enabled = false;
    const r = await call('POST', '/api/friend-awards/user-sounds', { body: WAV });
    expect(r.status).toBe(404);
    expect(calls).toEqual([]);
  });
});

describe('GET and DELETE /api/friend-awards/user-sounds', () => {
  it('lists only the signed-in account clips, with playback urls', async () => {
    rows = [
      {
        id: 3,
        name: 'x',
        seconds: 1,
        labelStatus: 'ready',
        labels: ['applause'],
        transcript: 'well done',
        createdAt: 5,
      },
    ];
    const r = await call('GET', '/api/friend-awards/user-sounds');
    expect(calls).toEqual([`list:${OWNER}`]);
    expect(r.json().sounds).toEqual([
      {
        id: 3,
        name: 'x',
        seconds: 1,
        labelStatus: 'ready',
        labels: ['applause'],
        transcript: 'well done',
        audioUrl: '/api/friend-awards/user-sounds/3/audio',
        createdAt: 5,
      },
    ]);
  });

  it('deletes by owner and 404s for someone else or a bad id', async () => {
    expect(
      (await call('DELETE', '/api/friend-awards/user-sounds', { query: { id: '42' } })).status,
    ).toBe(200);
    expect(
      (
        await call('DELETE', '/api/friend-awards/user-sounds', {
          query: { id: '42' },
          accountId: 8,
        })
      ).status,
    ).toBe(404);
    for (const id of ['0', '-1', 'abc', '1e3', '']) {
      expect(
        (await call('DELETE', '/api/friend-awards/user-sounds', { query: { id } })).status,
      ).toBe(404);
    }
  });
});

describe('PATCH /api/friend-awards/user-sounds (rename)', () => {
  it('renames the owner clip with the name cleaned like at upload', async () => {
    const r = await call('PATCH', '/api/friend-awards/user-sounds', {
      query: { id: '42', name: '  my \n  cheer ' },
    });
    expect(r.status).toBe(200);
    expect(r.json()).toEqual({ ok: true, name: 'my cheer' });
    expect(calls).toEqual([`rename:${OWNER}:42:my cheer`]);
  });

  it('allows an empty name (the clip shows as untitled)', async () => {
    const r = await call('PATCH', '/api/friend-awards/user-sounds', {
      query: { id: '42' },
    });
    expect(r.status).toBe(200);
    expect(calls).toEqual([`rename:${OWNER}:42:`]);
  });

  it('404s for someone else, a missing clip, or a bad id', async () => {
    expect(
      (
        await call('PATCH', '/api/friend-awards/user-sounds', {
          query: { id: '42', name: 'x' },
          accountId: 8,
        })
      ).status,
    ).toBe(404);
    for (const id of ['0', '-1', 'abc', '']) {
      expect(
        (await call('PATCH', '/api/friend-awards/user-sounds', { query: { id, name: 'x' } }))
          .status,
      ).toBe(404);
    }
  });

  it('the rename SQL only touches a row the caller owns', () => {
    expect(RENAME_USER_SOUND_SQL).toMatch(/WHERE id = \$1 AND owner_account_id = \$2/);
  });
});

describe('GET /api/friend-awards/user-sounds/:id/audio', () => {
  it('streams the mp3 with a long cache lifetime', async () => {
    const r = await call('GET', '/api/friend-awards/user-sounds/:id/audio', {
      params: { id: '42' },
    });
    expect(r.status).toBe(200);
    expect(r.res.getHeader('content-type')).toBe('audio/mpeg');
    expect(String(r.res.getHeader('cache-control'))).toContain('immutable');
    expect(r.res.body).toBe('mp3-bytes');
  });

  it('404s an unknown id and a non-numeric id', async () => {
    for (const id of ['99', 'abc', '42abc']) {
      expect(
        (await call('GET', '/api/friend-awards/user-sounds/:id/audio', { params: { id } })).status,
      ).toBe(404);
    }
  });
});

describe('user sound SQL', () => {
  it('never selects audio in a list, and scopes list/delete to the owner', () => {
    expect(LIST_USER_SOUNDS_SQL).not.toMatch(/mp3/);
    expect(LIST_USER_SOUNDS_SQL).toMatch(/owner_account_id = \$1/);
    expect(DELETE_USER_SOUND_SQL).toMatch(/id = \$1 AND owner_account_id = \$2/);
    expect(LIST_USER_SOUND_PICK_CANDIDATES_SQL).not.toMatch(/mp3/);
    expect(LIST_USER_SOUND_PICK_CANDIDATES_SQL).toMatch(/label_status <> 'pending'/);
    expect(GET_USER_SOUND_AUDIO_SQL).toMatch(/WHERE id = \$1/);
  });

  it('cascades with the account and bounds label status', () => {
    expect(FRIEND_AWARD_USER_SOUNDS_SCHEMA).toMatch(/REFERENCES accounts\(id\) ON DELETE CASCADE/);
    expect(FRIEND_AWARD_USER_SOUNDS_SCHEMA).toMatch(/'pending', 'ready', 'failed'/);
  });

  it('parseLabels keeps short strings only', () => {
    expect(parseLabels(['applause', 3, '', 'x'.repeat(61), ' cheer '])).toEqual([
      'applause',
      'cheer',
    ]);
    expect(parseLabels('nope')).toEqual([]);
  });
});
