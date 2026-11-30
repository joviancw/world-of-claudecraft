// REST surface for the private realm's player-awarded achievements (the
// service and its /award command live in server/custom_awards.ts): the
// recipient's own list, and the recipient's two controls, hide/show and
// reject. Account bearer plus an explicit ownership check on the named
// character (an unowned or unknown character answers the anti-enumeration
// 404), so only the recipient ever reads or changes their awards. With the
// private realm off the list answers `{ enabled: false, awards: [] }` and the
// writes 404, so a stock realm exposes nothing.

import type { Pool } from 'pg';
import { catalogVisibilityIsListed } from '../src/sim/custom_award_catalog_visibility';
import { parseCustomAwardVisibility } from '../src/sim/custom_award_visibility';
import { getAccountPortraitVersion } from './account_portrait_db';
import { awardImageConfig } from './award_image_config';
import { newAwardImageRequestId } from './award_image_requests_db';
import { nudgeAwardImageWorker } from './award_image_worker';
import {
  bustCustomAwardCatalog,
  catalogRowJson,
  readCustomAwardCatalog,
} from './custom_award_catalog_cache';
import { customAwardChanged } from './custom_award_changes';
import {
  type CustomAwardGrantResult,
  cleanAwardTemplateText,
  draftCustomAwardTemplate,
  grantCustomAwardFromTemplate,
  normalizeTemplateMaxGrants,
} from './custom_award_grant';
import { parseIssueRecipientLabels } from './custom_award_issue_input';
import {
  listCustomAwardRecipientNames,
  listCustomAwardRecipientNamesForAccount,
} from './custom_award_recipients_db';
import {
  type CustomAwardTemplatesStore,
  customAwardTemplatesStore,
} from './custom_award_templates_db';
import {
  customAwardInboxWire,
  customAwardOwnerWire,
  customAwardPublicWire,
  friendAwardAlertSoundUrlFromStorageKey,
  friendAwardSoundPublicUrl,
} from './custom_award_wire';
import { customAwardsService } from './custom_awards_bridge';
import { type CustomAwardsStore, customAwardsStore } from './custom_awards_db';
import { enqueueTemplateSoundPick } from './friend_award_sound_job';
import { ctxAccountId } from './http/context';
import { withBody } from './http/middleware/body';
import { requireAccount } from './http/middleware/require_account';
import type { Ctx, RouteDef } from './http/types';
import { json } from './http_util';
import { privateRealmRules } from './private_realm_config';
import { REALM } from './realm';

const NOT_FOUND = { error: 'character not found', code: 'character.not_found' } as const;
const INVALID_INPUT = { error: 'invalid input', code: 'deeds.invalid_input' } as const;
const INVALID_VISIBILITY = {
  error: 'invalid visibility',
  code: 'custom_award.invalid_visibility',
} as const;

export interface CustomAwardsRuntime {
  store: CustomAwardsStore;
  templates: CustomAwardTemplatesStore;
  ownsCharacter(accountId: number, characterId: number): Promise<boolean>;
  giverNameForIssue(accountId: number, characterId: number): Promise<string | null>;
  listIssueRecipientNames(characterId: number): Promise<string[]>;
  listIssueRecipientNamesForAccount(accountId: number): Promise<string[]>;
  anyOwnedCharacterId(accountId: number): Promise<number | null>;
  enabled(): boolean;
  achievementRules(): import('../src/sim/private_realm').PrivateRealmAchievementRules | null;
}

let runtime: CustomAwardsRuntime | null = null;

/** Install a test runtime (or null to fall back to the real database). */
export function configureCustomAwardsRuntime(rt: CustomAwardsRuntime | null): void {
  runtime = rt;
}

async function useRuntime(): Promise<CustomAwardsRuntime> {
  if (runtime) return runtime;
  const db = await import('./db');
  runtime = {
    store: customAwardsStore(() => db.pool as Pool, REALM),
    templates: customAwardTemplatesStore(() => db.pool as Pool, REALM),
    ownsCharacter: async (accountId, characterId) =>
      (await db.getCharacter(accountId, characterId)) !== null,
    giverNameForIssue: async (accountId, characterId) =>
      (await db.getCharacter(accountId, characterId))?.name ?? null,
    listIssueRecipientNames: async (characterId) =>
      listCustomAwardRecipientNames(db.pool as Pool, REALM, characterId),
    listIssueRecipientNamesForAccount: async (accountId) =>
      listCustomAwardRecipientNamesForAccount(db.pool as Pool, REALM, accountId),
    anyOwnedCharacterId: async (accountId) => {
      const row = await (db.pool as Pool).query(
        'SELECT id FROM characters WHERE account_id = $1 AND realm = $2 ORDER BY id LIMIT 1',
        [accountId, REALM],
      );
      const id = row.rows[0]?.id;
      return id !== undefined ? Number(id) : null;
    },
    enabled: () => privateRealmRules()?.achievements.customAwardsEnabled === true,
    achievementRules: () => privateRealmRules()?.achievements ?? null,
  };
  return runtime;
}

function positiveInt(raw: unknown): number | null {
  const n = typeof raw === 'string' ? Number(raw) : raw;
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : null;
}

function nonNegativeInt(raw: unknown): number {
  const n = typeof raw === 'string' ? Number(raw) : raw;
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) return 0;
  return n;
}

function templateRowJson(row: import('./custom_award_templates_db').CustomAwardTemplateRow) {
  const exhausted = row.maxGrants !== null && row.maxGrants > 0 && row.grantsUsed >= row.maxGrants;
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    isPublic: row.isPublic,
    defaultVisibility: row.defaultVisibility,
    maxGrants: row.maxGrants,
    grantsUsed: row.grantsUsed,
    exhausted,
    alertSoundStatus: row.alertSoundStatus,
    ...((): Record<string, string> => {
      const alertSoundUrl = friendAwardAlertSoundUrlFromStorageKey(
        row.alertSoundStatus === 'ready' ? row.alertSoundStorageKey : null,
      );
      return alertSoundUrl ? { alertSoundUrl } : {};
    })(),
    ...row.image,
    createdAt: row.createdAt,
  };
}

/** The owned character the request names, or null after answering 4xx. */
async function ownedCharacterId(
  ctx: Ctx,
  rt: CustomAwardsRuntime,
  raw: unknown,
): Promise<number | null> {
  const characterId = positiveInt(raw);
  if (characterId === null) {
    json(ctx.res, 400, INVALID_INPUT);
    return null;
  }
  if (!(await rt.ownsCharacter(ctxAccountId(ctx), characterId))) {
    json(ctx.res, 404, NOT_FOUND);
    return null;
  }
  return characterId;
}

/** Owned character for grant/create anchoring (body character optional). */
async function resolveActorCharacterId(
  ctx: Ctx,
  rt: CustomAwardsRuntime,
  raw: unknown,
): Promise<number | null> {
  const accountId = ctxAccountId(ctx);
  const explicit = positiveInt(raw);
  if (explicit !== null) {
    if (!(await rt.ownsCharacter(accountId, explicit))) {
      json(ctx.res, 404, NOT_FOUND);
      return null;
    }
    return explicit;
  }
  const any = await rt.anyOwnedCharacterId(accountId);
  if (any === null) json(ctx.res, 404, NOT_FOUND);
  return any;
}

/** GET /api/custom-award-recipients: other realm characters for the issue picker. */
async function listRecipientsHandler(ctx: Ctx): Promise<void> {
  const rt = await useRuntime();
  if (!rt.enabled()) {
    json(ctx.res, 200, { recipients: [] });
    return;
  }
  const accountId = ctxAccountId(ctx);
  const names = await rt.listIssueRecipientNamesForAccount(accountId);
  json(ctx.res, 200, {
    recipients: names.map((name) => ({ name })),
  });
}

/** GET /api/custom-awards/given: awards this account issued. */
async function listGivenHandler(ctx: Ctx): Promise<void> {
  const rt = await useRuntime();
  if (!rt.enabled()) {
    json(ctx.res, 200, { enabled: false, awards: [] });
    return;
  }
  const accountId = ctxAccountId(ctx);
  const given = await rt.store.listGivenByAccount(accountId);
  json(ctx.res, 200, {
    enabled: true,
    awards: given.map(({ image, ...row }) => ({ ...row, ...image })),
  });
}

/** GET /api/custom-awards/public?name=<character>: visible awards on a player. */
async function listPublicHandler(ctx: Ctx): Promise<void> {
  const rt = await useRuntime();
  if (!rt.enabled()) {
    json(ctx.res, 200, { enabled: false, awards: [] });
    return;
  }
  const raw = ctx.query.name;
  const name = (Array.isArray(raw) ? raw[0] : raw) ?? '';
  if (typeof name !== 'string' || name.trim() === '') {
    json(ctx.res, 400, INVALID_INPUT);
    return;
  }
  const awards = (await rt.store.listPublicForRecipientName(name)).map(customAwardPublicWire);
  json(ctx.res, 200, {
    enabled: true,
    awards,
  });
}

/** GET /api/custom-awards: earned awards for every character on this account. */
async function listHandler(ctx: Ctx): Promise<void> {
  const rt = await useRuntime();
  if (!rt.enabled()) {
    json(ctx.res, 200, { enabled: false, awards: [] });
    return;
  }
  const accountId = ctxAccountId(ctx);
  const awards = (await rt.store.listForAccount(accountId)).map(customAwardOwnerWire);
  json(ctx.res, 200, { enabled: true, awards });
}

/** POST /api/custom-awards/visibility { award, visibility }. */
async function visibilityHandler(ctx: Ctx): Promise<void> {
  const rt = await useRuntime();
  if (!rt.enabled()) {
    json(ctx.res, 404, NOT_FOUND);
    return;
  }
  const body = (ctx.body ?? {}) as Record<string, unknown>;
  const awardId = positiveInt(body.award);
  const visibility = parseCustomAwardVisibility(body.visibility);
  if (awardId === null || visibility === null) {
    json(
      ctx.res,
      400,
      visibility === null && awardId !== null ? INVALID_VISIBILITY : INVALID_INPUT,
    );
    return;
  }
  const accountId = ctxAccountId(ctx);
  const ok = await rt.store.setVisibility(accountId, awardId, visibility);
  if (!ok) return json(ctx.res, 404, NOT_FOUND);
  const syncChar = await rt.anyOwnedCharacterId(accountId);
  if (syncChar !== null) customAwardChanged(syncChar);
  json(ctx.res, 200, { ok: true });
}

/** POST /api/custom-awards/hide { character, award, hidden }. */
async function hideHandler(ctx: Ctx): Promise<void> {
  const rt = await useRuntime();
  if (!rt.enabled()) {
    json(ctx.res, 404, NOT_FOUND);
    return;
  }
  const body = (ctx.body ?? {}) as Record<string, unknown>;
  const awardId = positiveInt(body.award);
  if (awardId === null || typeof body.hidden !== 'boolean') {
    json(ctx.res, 400, INVALID_INPUT);
    return;
  }
  const accountId = ctxAccountId(ctx);
  const ok = await rt.store.setHidden(accountId, awardId, body.hidden);
  if (!ok) return json(ctx.res, 404, NOT_FOUND);
  const syncChar = await rt.anyOwnedCharacterId(accountId);
  if (syncChar !== null) customAwardChanged(syncChar);
  json(ctx.res, 200, { ok: true });
}

/** POST /api/custom-awards/reject { award }: permanent. */
async function rejectHandler(ctx: Ctx): Promise<void> {
  const rt = await useRuntime();
  if (!rt.enabled()) {
    json(ctx.res, 404, NOT_FOUND);
    return;
  }
  const body = (ctx.body ?? {}) as Record<string, unknown>;
  const awardId = positiveInt(body.award);
  if (awardId === null) {
    json(ctx.res, 400, INVALID_INPUT);
    return;
  }
  const accountId = ctxAccountId(ctx);
  const ok = await rt.store.reject(accountId, awardId);
  if (!ok) return json(ctx.res, 404, NOT_FOUND);
  const syncChar = await rt.anyOwnedCharacterId(accountId);
  if (syncChar !== null) customAwardChanged(syncChar);
  json(ctx.res, 200, { ok: true });
}

const readAccount = requireAccount({ scope: 'read' });
const activeAccount = requireAccount({ scope: 'active' });

/** GET /api/custom-award-templates: templates owned by this account. */
async function listTemplatesHandler(ctx: Ctx): Promise<void> {
  const rt = await useRuntime();
  if (!rt.enabled()) {
    json(ctx.res, 200, { enabled: false, templates: [] });
    return;
  }
  const accountId = ctxAccountId(ctx);
  const templates = (await rt.templates.listForAccount(accountId)).map(templateRowJson);
  json(ctx.res, 200, { enabled: true, templates });
}

/** GET /api/custom-award-templates/catalog: public paginated realm catalog. */
async function catalogTemplatesHandler(ctx: Ctx): Promise<void> {
  const rt = await useRuntime();
  if (!rt.enabled()) {
    json(ctx.res, 200, { enabled: false, entries: [] });
    return;
  }
  const rawLimit = ctx.query.limit;
  const rawOffset = ctx.query.offset;
  const limit = positiveInt(Array.isArray(rawLimit) ? rawLimit[0] : rawLimit) ?? 50;
  const offset = nonNegativeInt(Array.isArray(rawOffset) ? rawOffset[0] : rawOffset);
  const entries = await readCustomAwardCatalog(rt.templates, limit, offset);
  json(ctx.res, 200, {
    enabled: true,
    entries: entries.map(catalogRowJson),
  });
}

/** POST /api/custom-award-templates { character, title, description } */
async function createTemplateHandler(ctx: Ctx): Promise<void> {
  const rt = await useRuntime();
  const rules = rt.achievementRules();
  if (!rt.enabled() || !rules) return json(ctx.res, 404, NOT_FOUND);
  const body = (ctx.body ?? {}) as Record<string, unknown>;
  const characterId = await resolveActorCharacterId(ctx, rt, body.character);
  if (characterId === null) return;
  const draft = draftCustomAwardTemplate(
    String(body.title ?? ''),
    String(body.description ?? ''),
    rules,
  );
  if (!draft.ok) return json(ctx.res, 400, INVALID_INPUT);
  // The catalog-visibility pick is the single control: secret = not listed,
  // title_only / full = listed. A client that only sends the legacy is_public flag
  // maps to full (listed) or secret (unlisted).
  const legacyListed = body.is_public === true || body.isPublic === true;
  const defaultVisibility =
    parseCustomAwardVisibility(body.default_visibility ?? body.defaultVisibility) ??
    (legacyListed ? 'full' : 'secret');
  const isPublic = catalogVisibilityIsListed(defaultVisibility);
  const maxGrants = normalizeTemplateMaxGrants(
    body.max_grants ?? body.maxGrants,
    rules.maxGrantsPerTemplateCeiling,
  );
  const imageRequestId = awardImageConfig().enabled ? newAwardImageRequestId() : undefined;
  const outcome = await rt.templates.create(
    characterId,
    draft.title,
    draft.titleKey,
    draft.description,
    isPublic,
    maxGrants,
    defaultVisibility,
    rules.maxTemplatesPerOwner,
    imageRequestId ? { imageRequestId } : undefined,
  );
  if (outcome.kind === 'duplicate')
    return json(ctx.res, 409, {
      error: 'duplicate template',
      code: 'custom_award.template_duplicate',
    });
  if (outcome.kind === 'capped')
    return json(ctx.res, 409, { error: 'template cap', code: 'custom_award.template_cap' });
  bustCustomAwardCatalog();
  enqueueTemplateSoundPick(rt.templates, outcome.id, draft.title, draft.description);
  if (imageRequestId) nudgeAwardImageWorker();
  json(ctx.res, 200, { ok: true });
}

/** PATCH /api/custom-award-templates { character, template, is_public?, max_grants? } */
async function patchTemplateHandler(ctx: Ctx): Promise<void> {
  const rt = await useRuntime();
  const rules = rt.achievementRules();
  if (!rt.enabled() || !rules) return json(ctx.res, 404, NOT_FOUND);
  const body = (ctx.body ?? {}) as Record<string, unknown>;
  const templateId = positiveInt(body.template);
  if (templateId === null) return json(ctx.res, 400, INVALID_INPUT);
  const fields: {
    isPublic?: boolean | null;
    defaultVisibility?: import('../src/sim/custom_award_visibility').CustomAwardVisibility | null;
    maxGrants?: number | null;
    title?: string;
    description?: string;
  } = {};
  if (body.is_public !== undefined) fields.isPublic = body.is_public === true;
  else if (body.isPublic !== undefined) fields.isPublic = body.isPublic === true;
  const patchVisibility = parseCustomAwardVisibility(
    body.default_visibility ?? body.defaultVisibility,
  );
  if (patchVisibility !== null) {
    fields.defaultVisibility = patchVisibility;
    fields.isPublic = catalogVisibilityIsListed(patchVisibility);
  }
  if (body.max_grants !== undefined || body.maxGrants !== undefined) {
    fields.maxGrants = normalizeTemplateMaxGrants(
      body.max_grants ?? body.maxGrants,
      rules.maxGrantsPerTemplateCeiling,
    );
  }
  if (body.description !== undefined) {
    const description = cleanAwardTemplateText(String(body.description));
    if (description.length > rules.maxDescriptionLength) return json(ctx.res, 400, INVALID_INPUT);
    fields.description = description;
  }
  if (body.title !== undefined) {
    const draft = draftCustomAwardTemplate(String(body.title), '', rules);
    if (!draft.ok) return json(ctx.res, 400, INVALID_INPUT);
    fields.title = draft.title;
  }
  const outcome = await rt.templates.patch(ctxAccountId(ctx), templateId, fields);
  if (outcome === 'not_found') return json(ctx.res, 404, NOT_FOUND);
  if (outcome === 'locked')
    return json(ctx.res, 409, { error: 'locked', code: 'custom_award.template_locked' });
  if (outcome === 'duplicate')
    return json(ctx.res, 409, {
      error: 'duplicate template',
      code: 'custom_award.template_duplicate',
    });
  if (outcome === 'cap_too_low')
    return json(ctx.res, 409, { error: 'cap too low', code: 'custom_award.template_cap_too_low' });
  bustCustomAwardCatalog();
  if (outcome === 'ok' && (fields.title !== undefined || fields.description !== undefined)) {
    const tpl = await rt.templates.get(ctxAccountId(ctx), templateId);
    // The clip is picked from title + description, so either edit re-picks it (only
    // while nobody has earned the award yet; an earned award keeps its clip).
    if (tpl && tpl.grantsUsed === 0) {
      enqueueTemplateSoundPick(rt.templates, templateId, tpl.title, tpl.description);
    }
  }
  json(ctx.res, 200, { ok: true });
}

/** DELETE /api/custom-award-templates { character, template } */
async function deleteTemplateHandler(ctx: Ctx): Promise<void> {
  const rt = await useRuntime();
  if (!rt.enabled()) return json(ctx.res, 404, NOT_FOUND);
  const body = (ctx.body ?? {}) as Record<string, unknown>;
  const templateId = positiveInt(body.template);
  if (templateId === null) return json(ctx.res, 400, INVALID_INPUT);
  const deleted = await rt.templates.delete(ctxAccountId(ctx), templateId);
  if (deleted === 'locked')
    return json(ctx.res, 409, { error: 'locked', code: 'custom_award.template_locked' });
  if (deleted === 'not_found') return json(ctx.res, 404, NOT_FOUND);
  bustCustomAwardCatalog();
  json(ctx.res, 200, { ok: true });
}

/** GET /api/custom-awards/activity?since=<awardId>: new awards realm-wide (private realm). */
async function activityHandler(ctx: Ctx): Promise<void> {
  const rt = await useRuntime();
  if (!rt.enabled()) {
    json(ctx.res, 200, { enabled: false, awards: [] });
    return;
  }
  const raw = ctx.query.since;
  const since = nonNegativeInt(Array.isArray(raw) ? raw[0] : (raw ?? 0));
  const awards = await rt.store.listRealmActivitySince(since);
  json(ctx.res, 200, { enabled: true, awards: awards.map(customAwardInboxWire) });
}

/** GET /api/custom-awards/inbox?since=<awardId>: new awards for every owned character. */
async function inboxHandler(ctx: Ctx): Promise<void> {
  const rt = await useRuntime();
  if (!rt.enabled()) {
    json(ctx.res, 200, { enabled: false, awards: [] });
    return;
  }
  const raw = ctx.query.since;
  const since = nonNegativeInt(Array.isArray(raw) ? raw[0] : (raw ?? 0));
  const accountId = ctxAccountId(ctx);
  const awards = await rt.store.listInboxForAccount(accountId, since);
  json(ctx.res, 200, { enabled: true, awards: awards.map(customAwardInboxWire) });
}

async function grantIssueFromTemplate(
  rt: CustomAwardsRuntime,
  rules: NonNullable<ReturnType<CustomAwardsRuntime['achievementRules']>>,
  accountId: number,
  characterId: number,
  giverName: string,
  templateId: number,
  templateTitle: string,
  templateDescription: string,
  recipient: string,
  quiet = false,
): Promise<CustomAwardGrantResult | 'busy' | 'disabled'> {
  const svc = customAwardsService();
  if (svc) {
    return svc.finishGrant(
      { accountId, characterId, name: giverName },
      recipient,
      templateTitle,
      templateDescription,
      `ui:${templateId}`,
      templateId,
      { quiet },
    );
  }
  return grantCustomAwardFromTemplate(rt.store, {
    giverCharacterId: characterId,
    giverAccountId: accountId,
    giverName,
    recipientName: recipient,
    limits: rules,
    dailyCap: rules.dailyAwardCap,
    templateId,
  });
}

function customAwardGrantFailureCode(result: CustomAwardGrantResult): string {
  if (result.kind === 'not_found') return 'custom_award.not_found';
  if (result.kind === 'self') return 'custom_award.self';
  if (result.kind === 'duplicate') return 'custom_award.duplicate';
  if (result.kind === 'capped') return 'custom_award.daily_cap';
  if (result.kind === 'exhausted') return 'custom_award.exhausted';
  return 'deeds.invalid_input';
}

async function issueRevealJson(
  result: Extract<CustomAwardGrantResult, { kind: 'ok' }>,
  image: { imageUrl?: string; imagePending?: boolean },
): Promise<Record<string, unknown>> {
  const db = await import('./db');
  const recipientPortraitUpdatedAt = await getAccountPortraitVersion(
    db.pool,
    result.recipientAccountId,
  );
  const alertSoundUrl = result.alertSoundStorageKey
    ? friendAwardSoundPublicUrl(result.alertSoundStorageKey)
    : undefined;
  return {
    recipientAccountId: result.recipientAccountId,
    recipientPortraitUpdatedAt,
    ...(alertSoundUrl ? { alertSoundUrl } : {}),
    ...image,
  };
}

/** POST /api/custom-awards/issue { character, template, recipient | recipients[] } */
async function issueTemplateHandler(ctx: Ctx): Promise<void> {
  const rt = await useRuntime();
  const rules = rt.achievementRules();
  if (!rt.enabled() || !rules) return json(ctx.res, 404, NOT_FOUND);
  const body = (ctx.body ?? {}) as Record<string, unknown>;
  const templateId = positiveInt(body.template);
  const recipientLabels = parseIssueRecipientLabels(body);
  if (templateId === null || recipientLabels.length === 0) return json(ctx.res, 400, INVALID_INPUT);
  const accountId = ctxAccountId(ctx);
  const characterId = await resolveActorCharacterId(ctx, rt, body.character);
  if (characterId === null) return;
  const giverName = await rt.giverNameForIssue(accountId, characterId);
  if (!giverName) return json(ctx.res, 404, NOT_FOUND);
  const template = await rt.templates.get(ctxAccountId(ctx), templateId);
  if (!template) return json(ctx.res, 404, NOT_FOUND);

  const issued: Record<string, unknown>[] = [];
  const failed: { recipient: string; code: string }[] = [];
  const batchIssue = recipientLabels.length > 1;

  for (const recipientLabel of recipientLabels) {
    const result = await grantIssueFromTemplate(
      rt,
      rules,
      accountId,
      characterId,
      giverName,
      templateId,
      template.title,
      template.description,
      recipientLabel,
      batchIssue,
    );
    if (result === 'busy') return json(ctx.res, 429, { error: 'busy', code: 'custom_award.busy' });
    if (result === 'disabled') return json(ctx.res, 404, NOT_FOUND);
    if (result.kind !== 'ok') {
      failed.push({ recipient: recipientLabel, code: customAwardGrantFailureCode(result) });
      continue;
    }
    const reveal = await issueRevealJson(result, template.image ?? {});
    issued.push({ recipient: recipientLabel, ...reveal });
    customAwardChanged(result.recipientCharacterId);
  }

  if (issued.length === 0) {
    const code = failed[0]?.code ?? 'deeds.invalid_input';
    return json(ctx.res, 409, { ok: false, code, failed });
  }

  bustCustomAwardCatalog();

  if (batchIssue && issued.length > 0) {
    const svc = customAwardsService();
    if (svc) {
      const labels = issued
        .map((row) => (typeof row.recipient === 'string' ? row.recipient.trim() : ''))
        .filter(Boolean);
      svc.notifyBatchGrants({ accountId, characterId, name: giverName }, template.title, labels);
    }
  }

  if (recipientLabels.length === 1 && issued.length === 1) {
    json(ctx.res, 200, { ok: true, recipient: recipientLabels[0], ...issued[0] });
    return;
  }

  json(ctx.res, 200, { ok: true, issued, ...(failed.length > 0 ? { failed } : {}) });
}

export const routes: RouteDef[] = [
  {
    method: 'GET',
    path: '/api/custom-awards',
    surface: 'api',
    middleware: [readAccount],
    handler: listHandler,
  },
  {
    method: 'GET',
    path: '/api/custom-awards/given',
    surface: 'api',
    middleware: [readAccount],
    handler: listGivenHandler,
  },
  {
    method: 'GET',
    path: '/api/custom-awards/public',
    surface: 'api',
    middleware: [readAccount],
    handler: listPublicHandler,
  },
  {
    method: 'POST',
    path: '/api/custom-awards/visibility',
    surface: 'api',
    middleware: [activeAccount, withBody()],
    handler: visibilityHandler,
  },
  {
    method: 'POST',
    path: '/api/custom-awards/hide',
    surface: 'api',
    middleware: [activeAccount, withBody()],
    handler: hideHandler,
  },
  {
    method: 'POST',
    path: '/api/custom-awards/reject',
    surface: 'api',
    middleware: [activeAccount, withBody()],
    handler: rejectHandler,
  },
  {
    method: 'GET',
    path: '/api/custom-award-templates',
    surface: 'api',
    middleware: [readAccount],
    handler: listTemplatesHandler,
  },
  {
    method: 'GET',
    path: '/api/custom-award-templates/catalog',
    surface: 'api',
    handler: catalogTemplatesHandler,
  },
  {
    method: 'POST',
    path: '/api/custom-award-templates',
    surface: 'api',
    middleware: [activeAccount, withBody()],
    handler: createTemplateHandler,
  },
  {
    method: 'PATCH',
    path: '/api/custom-award-templates',
    surface: 'api',
    middleware: [activeAccount, withBody()],
    handler: patchTemplateHandler,
  },
  {
    method: 'DELETE',
    path: '/api/custom-award-templates',
    surface: 'api',
    middleware: [activeAccount, withBody()],
    handler: deleteTemplateHandler,
  },
  {
    method: 'GET',
    path: '/api/custom-awards/inbox',
    surface: 'api',
    middleware: [readAccount],
    handler: inboxHandler,
  },
  {
    method: 'GET',
    path: '/api/custom-awards/activity',
    surface: 'api',
    middleware: [readAccount],
    handler: activityHandler,
  },
  {
    method: 'GET',
    path: '/api/custom-award-recipients',
    surface: 'api',
    middleware: [readAccount],
    handler: listRecipientsHandler,
  },
  {
    method: 'POST',
    path: '/api/custom-awards/issue',
    surface: 'api',
    middleware: [activeAccount, withBody()],
    handler: issueTemplateHandler,
  },
];
