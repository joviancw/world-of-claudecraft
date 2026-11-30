// The private realm's custom-award REST surface (server/custom_awards_routes.ts).
process.env.DATABASE_URL ||= 'postgres://test:test@127.0.0.1:5433/wocc_custom_awards_routes';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetAwardImageConfigCache } from '../../server/award_image_config';
import type {
  CustomAwardTemplateRow,
  CustomAwardTemplatesStore,
} from '../../server/custom_award_templates_db';
import { setCustomAwardsService } from '../../server/custom_awards_bridge';
import type { CustomAwardRow, CustomAwardsStore } from '../../server/custom_awards_db';
import {
  type CustomAwardsRuntime,
  configureCustomAwardsRuntime,
  routes,
} from '../../server/custom_awards_routes';
import type { Ctx, Method, RouteDef } from '../../server/http/types';
import { fakeCtx } from './helpers/fake_ctx';
import type { FakeRes } from './helpers/fake_http';

const OWNER = 7;
const MINE = 101;

const award: CustomAwardRow = {
  id: 5,
  title: 'Pull Champion',
  description: 'Pulled the whole room.',
  giverName: 'Thorne',
  hidden: false,
  visibility: 'full',
  createdAt: 1_700_000_000,
};

const ACHIEVEMENT_RULES = {
  customAwardsEnabled: true,
  globalAnnouncements: true,
  maxTitleLength: 40,
  maxDescriptionLength: 160,
  dailyAwardCap: 10,
  maxTemplatesPerOwner: 50,
  maxGrantsPerTemplateCeiling: 8,
};

let enabled = true;
let calls: string[] = [];
let templateCalls: string[] = [];
let createOptions: Array<{ imageRequestId?: string } | undefined> = [];

function fakeStore(): CustomAwardsStore {
  return {
    findRecipient: async () => null,
    insert: async () => ({ kind: 'ok', id: 1 }),
    insertFromTemplate: async () => ({ kind: 'ok', id: 1 }),
    listInboxForAccount: async (accountId, since) => {
      calls.push(`inbox:${accountId}:${since}`);
      return [];
    },
    listRealmActivitySince: async (since) => {
      calls.push(`activity:${since}`);
      return [];
    },
    listFor: async (cid) => {
      calls.push(`list:${cid}`);
      return [award];
    },
    listForAccount: async (accountId) => {
      calls.push(`listAccount:${accountId}`);
      return [award];
    },
    listGivenBy: async (cid) => {
      calls.push(`given:${cid}`);
      return [];
    },
    listGivenByAccount: async (accountId) => {
      calls.push(`givenAccount:${accountId}`);
      return [];
    },
    listPublicForRecipientName: async (name) => {
      calls.push(`public:${name}`);
      return name === 'Bob' ? [award] : [];
    },
    setHidden: async (accountId, id, hidden) => {
      calls.push(`hide:${accountId}:${id}:${hidden}`);
      return accountId === OWNER && id === award.id;
    },
    setVisibility: async (accountId, id, visibility) => {
      calls.push(`visibility:${accountId}:${id}:${visibility}`);
      return accountId === OWNER && id === award.id;
    },
    listPatchScoreboard: async () => [],
    reject: async (accountId, id) => {
      calls.push(`reject:${accountId}:${id}`);
      return accountId === OWNER && id === award.id;
    },
  };
}

const template: CustomAwardTemplateRow = {
  id: 9,
  title: 'MVP',
  description: 'Carried the run.',
  isPublic: false,
  defaultVisibility: 'full',
  maxGrants: null,
  grantsUsed: 0,
  alertSoundStatus: 'ready',
  alertSoundStorageKey: null,
  image: {},
  createdAt: 1_700_000_100,
};

function fakeTemplates(): CustomAwardTemplatesStore {
  return {
    listCatalog: async (limit, offset) => {
      templateCalls.push(`catalog:${limit}:${offset}`);
      return [];
    },
    listUsedAlertSoundIds: async () => [],
    userSounds: { listPickCandidates: async () => [], getAudio: async () => null } as never,
    listFor: async (cid) => {
      templateCalls.push(`listTemplates:${cid}`);
      return [template];
    },
    listForAccount: async (accountId) => {
      templateCalls.push(`listTemplatesAccount:${accountId}`);
      return [template];
    },
    create: async (
      cid,
      title,
      titleKey,
      description,
      isPublic,
      maxGrants,
      _defaultVisibility,
      max,
      options,
    ) => {
      createOptions.push(options);
      templateCalls.push(
        `create:${cid}:${title}:${titleKey}:${description}:${isPublic}:${maxGrants}:${max}`,
      );
      return { kind: 'ok', id: template.id };
    },
    setAlertSoundStatus: async () => {},
    patch: async (accountId, id, fields) => {
      templateCalls.push(`patch:${accountId}:${id}:${JSON.stringify(fields)}`);
      return 'ok';
    },
    delete: async (accountId, id) => {
      templateCalls.push(`delete:${accountId}:${id}`);
      return id === template.id ? 'ok' : 'not_found';
    },
    get: async (accountId, id) => {
      templateCalls.push(`get:${accountId}:${id}`);
      return id === template.id
        ? {
            id: template.id,
            title: template.title,
            titleKey: 'mvp',
            description: template.description,
            isPublic: template.isPublic,
            defaultVisibility: template.defaultVisibility,
            maxGrants: template.maxGrants,
            grantsUsed: template.grantsUsed,
          }
        : null;
    },
  };
}

function baseRuntime(): CustomAwardsRuntime {
  return {
    store: fakeStore(),
    templates: fakeTemplates(),
    ownsCharacter: async (accountId, characterId) => accountId === OWNER && characterId === MINE,
    giverNameForIssue: async (accountId, characterId) =>
      accountId === OWNER && characterId === MINE ? 'Giver' : null,
    listIssueRecipientNames: async () => ['OtherPlayer'],
    listIssueRecipientNamesForAccount: async () => ['OtherPlayer'],
    anyOwnedCharacterId: async (accountId) => (accountId === OWNER ? MINE : null),
    enabled: () => enabled,
    achievementRules: () => (enabled ? ACHIEVEMENT_RULES : null),
  };
}

beforeEach(() => {
  enabled = true;
  calls = [];
  templateCalls = [];
  createOptions = [];
  setCustomAwardsService(null);
  configureCustomAwardsRuntime(baseRuntime());
});
afterEach(() => {
  configureCustomAwardsRuntime(null);
  setCustomAwardsService(null);
});

function route(method: Method, path: string): RouteDef {
  const r = routes.find((x) => x.method === method && x.path === path);
  if (!r) throw new Error(`missing ${method} ${path}`);
  return r;
}

async function call(
  method: Method,
  path: string,
  init: { query?: Record<string, string>; body?: unknown; accountId?: number },
): Promise<{ status: number; body: Record<string, unknown> }> {
  const ctx: Ctx = fakeCtx({
    method,
    url: path,
    query: init.query,
    body: init.body,
    account: { accountId: init.accountId ?? OWNER, scope: 'full' },
  });
  await route(method, path).handler(ctx);
  const res = ctx.res as unknown as FakeRes;
  return { status: res.statusCode, body: JSON.parse(res.body) };
}

describe('GET /api/custom-awards/activity', () => {
  it('lists new realm awards since an id', async () => {
    const r = await call('GET', '/api/custom-awards/activity', { query: { since: '3' } });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ enabled: true, awards: [] });
    expect(calls).toEqual(['activity:3']);
  });
});

describe('GET /api/custom-awards', () => {
  it('lists earned awards for the signed-in account', async () => {
    const r = await call('GET', '/api/custom-awards', {});
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ enabled: true, awards: [award] });
    expect(calls).toEqual([`listAccount:${OWNER}`]);
  });
});

describe('POST /api/custom-awards/hide and /reject', () => {
  it('hides and rejects by account ownership of the award', async () => {
    const hide = { award: award.id, hidden: true };
    expect((await call('POST', '/api/custom-awards/hide', { body: hide })).status).toBe(200);
    const show = { ...hide, hidden: false };
    expect((await call('POST', '/api/custom-awards/hide', { body: show })).status).toBe(200);
    expect(calls).toEqual([`hide:${OWNER}:5:true`, `hide:${OWNER}:5:false`]);

    const r = await call('POST', '/api/custom-awards/reject', { body: { award: award.id } });
    expect(r).toEqual({ status: 200, body: { ok: true } });
    expect(calls).toEqual([`hide:${OWNER}:5:true`, `hide:${OWNER}:5:false`, `reject:${OWNER}:5`]);
  });
});

describe('DELETE /api/custom-award-templates', () => {
  it('deletes when the store allows it', async () => {
    const r = await call('DELETE', '/api/custom-award-templates', {
      body: { character: MINE, template: template.id },
    });
    expect(r).toEqual({ status: 200, body: { ok: true } });
    expect(templateCalls).toContain(`delete:${OWNER}:${template.id}`);
  });

  it('maps a locked store outcome to 409', async () => {
    configureCustomAwardsRuntime({
      ...baseRuntime(),
      templates: {
        ...fakeTemplates(),
        delete: async () => 'locked',
      },
    });
    const r = await call('DELETE', '/api/custom-award-templates', {
      body: { character: MINE, template: template.id },
    });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('custom_award.template_locked');
  });
});

describe('POST /api/custom-award-templates image request', () => {
  const body = { character: MINE, title: 'Night Owl', description: 'Logged in at 3am.' };
  const saved = { ...process.env };

  afterEach(() => {
    for (const k of ['AWARD_IMAGE_SERVICE_URL', 'AWARD_IMAGE_API_KEY']) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    resetAwardImageConfigCache();
  });

  it('creates exactly as before when the image service is not configured', async () => {
    delete process.env.AWARD_IMAGE_SERVICE_URL;
    resetAwardImageConfigCache();
    const r = await call('POST', '/api/custom-award-templates', { body });
    expect(r).toEqual({ status: 200, body: { ok: true } });
    expect(createOptions).toEqual([undefined]);
  });

  it('queues one image request with the create and answers without waiting on Windows', async () => {
    // TEST-NET-1: never reachable, and the worker is not started in this test.
    process.env.AWARD_IMAGE_SERVICE_URL = 'http://192.0.2.1:8765';
    process.env.AWARD_IMAGE_API_KEY = 'route-test-key';
    resetAwardImageConfigCache();
    const t0 = Date.now();
    const r = await call('POST', '/api/custom-award-templates', { body });
    expect(r).toEqual({ status: 200, body: { ok: true } });
    expect(Date.now() - t0).toBeLessThan(1_000);
    expect(createOptions).toHaveLength(1);
    expect(createOptions[0]?.imageRequestId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(JSON.stringify(r.body)).not.toContain('route-test-key');
  });
});
