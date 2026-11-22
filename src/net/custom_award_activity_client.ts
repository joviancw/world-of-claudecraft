// Realm-wide poll for new friend awards (website issue and offline grants).

import { apiUrl } from '../client_origin';
import type { CustomAwardInboxRow } from '../world_api/deeds';
import { parseCustomAwardInboxBody } from './custom_award_inbox_client';

export async function fetchCustomAwardActivity(
  token: string,
  base: string,
  sinceAwardId: number,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<CustomAwardInboxRow[] | null> {
  try {
    const res = await fetchImpl(
      apiUrl(`/api/custom-awards/activity?since=${encodeURIComponent(String(sinceAwardId))}`, base),
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!res.ok) return null;
    return parseCustomAwardInboxBody(await res.json());
  } catch {
    return null;
  }
}