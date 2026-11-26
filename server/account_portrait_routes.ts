import type * as http from 'node:http';
import { getAccountPortraitBytes, upsertAccountPortrait } from './account_portrait_db';
import {
  MAX_ACCOUNT_PORTRAIT_UPLOAD_BYTES,
  normalizeAccountPortraitImage,
} from './account_portrait_process';
import { accountAndScopeForToken, moderationStatusForAccount, pool } from './db';
import { ctxAccountId } from './http/context';
import { createActiveGuard, createReadGuard } from './http/middleware/bearer_active_guard';
import { ASSET_UPLOAD_POLICY, rateLimit } from './http/middleware/rate_limit';
import type { Ctx, RouteDef } from './http/types';
import { contentLengthExceeds, json, readBinaryBody } from './http_util';
import { privateRealmRules } from './private_realm_config';

export const MAX_ACCOUNT_PORTRAIT_BYTES = MAX_ACCOUNT_PORTRAIT_UPLOAD_BYTES;

const TOO_LARGE = { error: 'portrait too large', code: 'account.portrait_too_large' } as const;
const BAD_IMAGE = { error: 'invalid portrait', code: 'account.portrait_invalid' } as const;
const DISABLED = { error: 'not available', code: 'custom_award.disabled' } as const;

const portraitGuardDb = () => ({ accountAndScopeForToken, moderationStatusForAccount });
const activeGuard = createActiveGuard(portraitGuardDb);
const readGuard = createReadGuard(portraitGuardDb);

function portraitsEnabled(): boolean {
  return privateRealmRules()?.achievements.customAwardsEnabled === true;
}

async function uploadHandler(ctx: Ctx): Promise<void> {
  if (!portraitsEnabled()) {
    json(ctx.res, 404, DISABLED);
    return;
  }
  const req = ctx.req;
  if (contentLengthExceeds(req, MAX_ACCOUNT_PORTRAIT_BYTES)) {
    req.socket?.destroy();
    json(ctx.res, 413, TOO_LARGE);
    return;
  }
  let bytes: Buffer;
  try {
    bytes = await readBinaryBody(req, MAX_ACCOUNT_PORTRAIT_BYTES);
  } catch {
    json(ctx.res, 400, BAD_IMAGE);
    return;
  }
  const normalized = await normalizeAccountPortraitImage(bytes);
  if (!normalized) {
    json(ctx.res, 400, BAD_IMAGE);
    return;
  }
  const accountId = ctxAccountId(ctx);
  const updatedMs = await upsertAccountPortrait(pool, accountId, normalized);
  json(ctx.res, 200, { ok: true, accountId, updatedAt: updatedMs });
}

async function getPortraitHandler(
  ctx: Ctx,
  accountId: number,
  res: http.ServerResponse,
): Promise<void> {
  if (!portraitsEnabled()) {
    json(res, 404, DISABLED);
    return;
  }
  const row = await getAccountPortraitBytes(pool, accountId);
  if (!row) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/plain');
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.end('');
    return;
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.setHeader('Content-Length', row.png.length);
  res.end(row.png);
}

async function portraitByIdHandler(ctx: Ctx): Promise<void> {
  const raw = ctx.params.accountId;
  const accountId = Number(raw);
  if (!Number.isInteger(accountId) || accountId <= 0) {
    json(ctx.res, 400, { error: 'invalid input', code: 'deeds.invalid_input' });
    return;
  }
  await getPortraitHandler(ctx, accountId, ctx.res);
}

async function portraitSelfHandler(ctx: Ctx): Promise<void> {
  if (!portraitsEnabled()) {
    json(ctx.res, 404, DISABLED);
    return;
  }
  const accountId = ctxAccountId(ctx);
  const row = await getAccountPortraitBytes(pool, accountId);
  json(ctx.res, 200, {
    accountId,
    hasPortrait: row !== null,
    updatedAt: row?.updatedMs ?? null,
  });
}

export const routes: RouteDef[] = [
  {
    method: 'POST',
    path: '/api/account/portrait',
    surface: 'api',
    meta: { requestBody: 'binary' },
    middleware: [activeGuard, rateLimit(ASSET_UPLOAD_POLICY)],
    handler: uploadHandler,
  },
  {
    method: 'GET',
    path: '/api/account/portrait',
    surface: 'api',
    middleware: [readGuard],
    handler: portraitSelfHandler,
  },
  {
    method: 'GET',
    path: '/api/account/portrait/:accountId',
    surface: 'api',
    meta: { publicRead: true, envelope: 'binary' },
    handler: portraitByIdHandler,
  },
];
