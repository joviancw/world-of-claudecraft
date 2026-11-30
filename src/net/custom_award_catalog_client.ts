// Public realm catalog of player-authored award templates (homepage browse).

import { apiUrl } from '../client_origin';
import { parseFriendAwardAlertSoundStatus } from '../ui/custom_award_sound_pick_status';
import { parseFriendAwardImageFields } from '../ui/friend_award_image_url';
import type { CustomAwardCatalogEntry } from '../world_api/deeds';
import { coerceAwardCount, coerceMaxGrants } from './custom_award_parse';

function asCatalogEntry(raw: unknown): CustomAwardCatalogEntry | null {
  const r = raw as Record<string, unknown> | null;
  if (
    !r ||
    typeof r.id !== 'number' ||
    typeof r.title !== 'string' ||
    typeof r.description !== 'string' ||
    typeof r.authorName !== 'string' ||
    typeof r.createdAt !== 'number'
  ) {
    return null;
  }
  const maxRaw = r.maxGrants ?? r.max_grants;
  const usedRaw = r.grantsUsed ?? r.grants_used;
  const maxGrants = coerceMaxGrants(maxRaw);
  const grantsUsed = coerceAwardCount(usedRaw);
  const alertSoundUrl =
    typeof r.alertSoundUrl === 'string' && r.alertSoundUrl.trim() !== ''
      ? r.alertSoundUrl.trim()
      : undefined;
  const alertSoundStatus = parseFriendAwardAlertSoundStatus(r.alertSoundStatus);
  const recipients = Array.isArray(r.recipients)
    ? r.recipients.filter((n): n is string => typeof n === 'string' && n !== '')
    : [];
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    authorName: r.authorName ?? String(r.author_name ?? ''),
    maxGrants,
    grantsUsed,
    exhausted: r.exhausted === true,
    recipients,
    createdAt: r.createdAt,
    ...(alertSoundUrl ? { alertSoundUrl } : {}),
    ...(alertSoundStatus ? { alertSoundStatus } : {}),
    ...parseFriendAwardImageFields(r),
  };
}

export function parseCustomAwardCatalogBody(body: unknown): CustomAwardCatalogEntry[] | null {
  const b = body as { enabled?: unknown; entries?: unknown } | null;
  if (b?.enabled !== true) return null;
  const entries = b.entries;
  if (!Array.isArray(entries)) return null;
  const out: CustomAwardCatalogEntry[] = [];
  for (const raw of entries) {
    const row = asCatalogEntry(raw);
    if (row) out.push(row);
  }
  return out;
}

export async function fetchCustomAwardCatalog(
  base: string,
  limit = 50,
  offset = 0,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<CustomAwardCatalogEntry[] | null> {
  try {
    const res = await fetchImpl(
      apiUrl(
        `/api/custom-award-templates/catalog?limit=${encodeURIComponent(String(limit))}&offset=${encodeURIComponent(String(offset))}`,
        base,
      ),
    );
    if (!res.ok) return null;
    return parseCustomAwardCatalogBody(await res.json());
  } catch {
    return null;
  }
}
