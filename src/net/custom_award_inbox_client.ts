// Homepage poll for new friend awards on every owned character.

import { apiUrl } from '../client_origin';
import { parseFriendAwardImageFields } from '../ui/friend_award_image_url';
import type { CustomAwardInboxRow } from '../world_api/deeds';

function asFiniteNumber(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function asInboxRow(raw: unknown): CustomAwardInboxRow | null {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r.title !== 'string' || typeof r.description !== 'string') return null;
  const id = asFiniteNumber(r.id);
  const recipientCharacterId = asFiniteNumber(r.recipientCharacterId);
  const createdAt = asFiniteNumber(r.createdAt);
  if (
    id === null ||
    recipientCharacterId === null ||
    createdAt === null ||
    typeof r.giverName !== 'string' ||
    typeof r.recipientName !== 'string'
  ) {
    return null;
  }
  const recipientAccountId = asFiniteNumber(r.recipientAccountId) ?? 0;
  const portraitRaw = r.recipientPortraitUpdatedAt;
  const recipientPortraitUpdatedAt =
    portraitRaw === null || portraitRaw === undefined
      ? null
      : asFiniteNumber(portraitRaw);
  const alertSoundUrl =
    typeof r.alertSoundUrl === 'string' && r.alertSoundUrl.trim() !== ''
      ? r.alertSoundUrl.trim()
      : undefined;
  return {
    id,
    title: r.title,
    description: r.description,
    giverName: r.giverName,
    recipientName: r.recipientName,
    recipientCharacterId,
    recipientAccountId,
    recipientPortraitUpdatedAt,
    createdAt,
    ...(alertSoundUrl ? { alertSoundUrl } : {}),
    ...parseFriendAwardImageFields(r),
  };
}

export function parseCustomAwardInboxBody(body: unknown): CustomAwardInboxRow[] | null {
  const b = body as { enabled?: unknown; awards?: unknown } | null;
  if (b?.enabled !== true) return null;
  const awards = b.awards;
  if (!Array.isArray(awards)) return null;
  const out: CustomAwardInboxRow[] = [];
  for (const raw of awards) {
    const row = asInboxRow(raw);
    if (row) out.push(row);
  }
  return out;
}

export async function fetchCustomAwardInbox(
  token: string,
  base: string,
  sinceAwardId: number,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<CustomAwardInboxRow[] | null> {
  try {
    const res = await fetchImpl(
      apiUrl(`/api/custom-awards/inbox?since=${encodeURIComponent(String(sinceAwardId))}`, base),
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!res.ok) return null;
    return parseCustomAwardInboxBody(await res.json());
  } catch {
    return null;
  }
}