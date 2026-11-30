// The online half of IWorldDeeds.customAwardTemplates: saved award templates
// and issue over REST (server/custom_awards_routes.ts).

import { apiUrl } from '../client_origin';
import { parseCustomAwardVisibility } from '../sim/custom_award_visibility';
import { parseFriendAwardAlertSoundStatus } from '../ui/custom_award_sound_pick_status';
import { parseFriendAwardImageFields } from '../ui/friend_award_image_url';
import type {
  CustomAwardIssueBatchResult,
  CustomAwardIssueResult,
  CustomAwardTemplateCreateOutcome,
  CustomAwardTemplateDeleteOutcome,
  CustomAwardTemplatePatchOptions,
  CustomAwardTemplatePatchOutcome,
  CustomAwardTemplatesSource,
  CustomAwardTemplateView,
} from '../world_api/deeds';
import { fetchCustomAwardCatalog } from './custom_award_catalog_client';
import { parseCustomAwardIssueBatchResult } from './custom_award_issue_batch';
import { parseCustomAwardIssueResult } from './custom_award_issue_result';
import { coerceAwardCount, coerceMaxGrants } from './custom_award_parse';
import { fetchCustomAwardRecipients } from './custom_award_recipients_client';
import type { CustomAwardsAuth } from './custom_awards_client';

function asTemplate(raw: unknown): CustomAwardTemplateView | null {
  const r = raw as Record<string, unknown> | null;
  if (
    !r ||
    typeof r.id !== 'number' ||
    typeof r.title !== 'string' ||
    typeof r.description !== 'string' ||
    typeof r.createdAt !== 'number'
  ) {
    return null;
  }
  const maxGrants = coerceMaxGrants(r.maxGrants ?? r.max_grants);
  const defaultVisibility =
    parseCustomAwardVisibility(r.defaultVisibility ?? r.default_visibility) ?? 'full';
  const alertSoundStatus = parseFriendAwardAlertSoundStatus(
    r.alertSoundStatus ?? r.alert_sound_status,
  );
  const alertSoundUrl =
    typeof r.alertSoundUrl === 'string' && r.alertSoundUrl.trim() !== ''
      ? r.alertSoundUrl.trim()
      : undefined;
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    isPublic: r.isPublic === true || r.is_public === true,
    defaultVisibility,
    maxGrants,
    grantsUsed: coerceAwardCount(r.grantsUsed ?? r.grants_used),
    exhausted: r.exhausted === true,
    createdAt: r.createdAt,
    ...(alertSoundStatus ? { alertSoundStatus } : {}),
    ...(alertSoundUrl ? { alertSoundUrl } : {}),
    ...parseFriendAwardImageFields(r),
  };
}

export function parseCustomAwardTemplatesBody(body: unknown): CustomAwardTemplateView[] | null {
  const b = body as { enabled?: unknown; templates?: unknown } | null;
  if (b?.enabled !== true) return null;
  const templates = b.templates;
  if (!Array.isArray(templates)) return null;
  const out: CustomAwardTemplateView[] = [];
  for (const raw of templates) {
    const view = asTemplate(raw);
    if (view) out.push(view);
  }
  return out;
}

function createCode(
  status: number,
  body: Record<string, unknown>,
): CustomAwardTemplateCreateOutcome {
  if (status === 200 && body.ok === true) return 'ok';
  if (status === 400) return 'invalid';
  const code = body.code;
  if (code === 'custom_award.template_duplicate') return 'duplicate';
  if (code === 'custom_award.template_cap') return 'capped';
  return 'failed';
}

export function customAwardTemplatesClient(
  auth: () => CustomAwardsAuth,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): CustomAwardTemplatesSource {
  const authHeaders = (a: CustomAwardsAuth, jsonBody?: unknown) => ({
    ...(jsonBody !== undefined ? { 'Content-Type': 'application/json' as const } : {}),
    Authorization: `Bearer ${a.token}`,
  });
  return {
    async list() {
      const a = auth();
      try {
        const res = await fetchImpl(apiUrl('/api/custom-award-templates', a.base), {
          headers: authHeaders(a),
          cache: 'no-store',
        });
        if (!res.ok) return null;
        return parseCustomAwardTemplatesBody(await res.json());
      } catch {
        return null;
      }
    },
    async create(title, description, options) {
      const a = auth();
      const payload: Record<string, unknown> = {
        character: a.characterId,
        title,
        description,
      };
      if (options?.isPublic === true) payload.is_public = true;
      if (options?.maxGrants !== undefined) payload.max_grants = options.maxGrants;
      if (options?.defaultVisibility) payload.default_visibility = options.defaultVisibility;
      try {
        const res = await fetchImpl(apiUrl('/api/custom-award-templates', a.base), {
          method: 'POST',
          headers: authHeaders(a, payload),
          body: JSON.stringify(payload),
        });
        const body = (await res.json()) as Record<string, unknown>;
        return createCode(res.status, body);
      } catch {
        return 'failed';
      }
    },
    async patch(templateId, options: CustomAwardTemplatePatchOptions) {
      const a = auth();
      const payload: Record<string, unknown> = { character: a.characterId, template: templateId };
      if (options.isPublic !== undefined) payload.is_public = options.isPublic;
      if (options.maxGrants !== undefined) payload.max_grants = options.maxGrants;
      if (options.defaultVisibility !== undefined)
        payload.default_visibility = options.defaultVisibility;
      if (options.title !== undefined) payload.title = options.title;
      if (options.description !== undefined) payload.description = options.description;
      try {
        const res = await fetchImpl(apiUrl('/api/custom-award-templates', a.base), {
          method: 'PATCH',
          headers: authHeaders(a, payload),
          body: JSON.stringify(payload),
        });
        if (res.ok) return 'ok';
        const body = (await res.json()) as Record<string, unknown>;
        const code = body.code;
        if (code === 'custom_award.template_duplicate') return 'duplicate';
        if (code === 'custom_award.template_locked') return 'locked';
        if (code === 'custom_award.template_cap_too_low') return 'cap_too_low';
        return 'failed';
      } catch {
        return 'failed';
      }
    },
    async delete(templateId) {
      const a = auth();
      try {
        const res = await fetchImpl(apiUrl('/api/custom-award-templates', a.base), {
          method: 'DELETE',
          headers: authHeaders(a, { character: a.characterId, template: templateId }),
          body: JSON.stringify({ character: a.characterId, template: templateId }),
        });
        if (res.ok) return 'ok';
        if (res.status === 409) return 'locked';
        return 'failed';
      } catch {
        return 'failed';
      }
    },
    async listRecipientNames() {
      const a = auth();
      try {
        return await fetchCustomAwardRecipients(a.base, a.token);
      } catch {
        return null;
      }
    },
    async catalog() {
      return fetchCustomAwardCatalog(auth().base, 50, 0, fetchImpl);
    },
    async issue(templateId, recipientName): Promise<CustomAwardIssueResult> {
      const a = auth();
      try {
        const res = await fetchImpl(apiUrl('/api/custom-awards/issue', a.base), {
          method: 'POST',
          headers: authHeaders(a, {
            character: a.characterId,
            template: templateId,
            recipient: recipientName,
          }),
          body: JSON.stringify({
            character: a.characterId,
            template: templateId,
            recipient: recipientName,
          }),
        });
        if (res.status === 429) return { outcome: 'busy' };
        const body = (await res.json()) as Record<string, unknown>;
        return parseCustomAwardIssueResult(body);
      } catch {
        return { outcome: 'failed' };
      }
    },
    async issueMany(templateId, recipientNames): Promise<CustomAwardIssueBatchResult> {
      const labels = recipientNames.map((n) => n.trim()).filter(Boolean);
      if (labels.length === 0) return { issued: [], failed: [] };
      const a = auth();
      try {
        const payload =
          labels.length === 1
            ? {
                character: a.characterId,
                template: templateId,
                recipient: labels[0],
              }
            : {
                character: a.characterId,
                template: templateId,
                recipients: labels,
              };
        const res = await fetchImpl(apiUrl('/api/custom-awards/issue', a.base), {
          method: 'POST',
          headers: authHeaders(a, payload),
          body: JSON.stringify(payload),
        });
        if (res.status === 429) {
          return {
            issued: [],
            failed: labels.map((recipientName) => ({ recipientName, outcome: 'busy' as const })),
          };
        }
        const body = (await res.json()) as Record<string, unknown>;
        return parseCustomAwardIssueBatchResult(body);
      } catch {
        return {
          issued: [],
          failed: labels.map((recipientName) => ({ recipientName, outcome: 'failed' as const })),
        };
      }
    },
  };
}
