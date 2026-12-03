import { afterEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.DATABASE_URL ??= 'postgres://test:test@127.0.0.1:5433/wocc_web_play_countdown';
});

import { GameServer } from '../../server/game';
import { compose } from '../../server/http/compose';
import { withErrors } from '../../server/http/middleware/with_errors';
import type { Method, Middleware } from '../../server/http/types';
import {
  configureInternalRuntime,
  resetInternalRuntimeForTests,
  routes,
} from '../../server/internal';
import { type FakeRes, fakeCtx } from './helpers';

function routeFor(method: Method, path: string) {
  const route = routes.find((r) => r.method === method && r.path === path);
  if (!route) throw new Error(`no route ${method} ${path}`);
  return route;
}

async function runRoute(
  method: Method,
  path: string,
  opts: {
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
) {
  const route = routeFor(method, path);
  const terminal: Middleware = async (c) => {
    await route.handler(c);
  };
  const ctx = fakeCtx({
    method,
    url: path,
    headers: opts.headers,
    body: opts.body,
  });
  const stack: Middleware[] = [
    withErrors({ surface: route.meta?.envelope }),
    ...(route.middleware ?? []),
    terminal,
  ];
  await compose(stack)(ctx);
  const fake = ctx.res as unknown as FakeRes;
  return {
    status: fake.statusCode,
    body: fake.body ? JSON.parse(fake.body) : undefined,
  };
}

describe('POST /internal/web-play-countdown', () => {
  const prevGate = process.env.WEB_PLAY_GATE;
  const prevSecret = process.env.RESTART_COUNTDOWN_SECRET;

  afterEach(() => {
    resetInternalRuntimeForTests();
    if (prevGate === undefined) delete process.env.WEB_PLAY_GATE;
    else process.env.WEB_PLAY_GATE = prevGate;
    if (prevSecret === undefined) delete process.env.RESTART_COUNTDOWN_SECRET;
    else process.env.RESTART_COUNTDOWN_SECRET = prevSecret;
  });

  it('starts a countdown when gated and authenticated', async () => {
    process.env.WEB_PLAY_GATE = '1';
    process.env.RESTART_COUNTDOWN_SECRET = 'deploy-secret-deploy-secret';
    const game = new GameServer();
    configureInternalRuntime(game);
    const result = await runRoute('POST', '/internal/web-play-countdown', {
      headers: { 'x-woc-deploy-secret': process.env.RESTART_COUNTDOWN_SECRET },
      body: { duration_seconds: 120 },
    });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      success: true,
      data: { started: true, unlock_at_ms: expect.any(Number) },
    });
  });
});
