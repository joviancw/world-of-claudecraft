// Maps visible friend awards into the Eastbrook monument honour shape
// (src/sim/content/realm_builders.ts). Private realms with custom awards use
// this instead of the admin realm-builder table.

import type { RealmBuilderHonour } from './realm_builders';

export interface FriendAwardSpotlightRow {
  recipientName: string;
  awardTitle: string;
  giverName: string;
  createdAtMs: number;
}

export const FRIEND_AWARD_SPOTLIGHT_LIMIT = 24;

/** True when the monument should use friend-award chrome and layout. */
export function isFriendAwardHonour(honour: RealmBuilderHonour): boolean {
  const title = honour.awardTitle;
  return typeof title === 'string' && title.trim().length > 0;
}

export function friendAwardSpotlightHonours(
  rows: readonly FriendAwardSpotlightRow[],
  limit = FRIEND_AWARD_SPOTLIGHT_LIMIT,
): RealmBuilderHonour[] {
  const cap = Math.max(1, Math.min(limit, FRIEND_AWARD_SPOTLIGHT_LIMIT));
  const out: RealmBuilderHonour[] = [];
  for (const row of rows) {
    if (out.length >= cap) break;
    const recipientName = row.recipientName.trim();
    const awardTitle = row.awardTitle.trim();
    const giverName = row.giverName.trim();
    if (!recipientName || !awardTitle) continue;
    const when = new Date(row.createdAtMs);
    if (!Number.isFinite(when.getTime())) continue;
    out.push(
      Object.freeze({
        year: when.getUTCFullYear(),
        month: when.getUTCMonth() + 1,
        name: recipientName,
        awardTitle,
        ...(giverName ? { giverName } : {}),
      }),
    );
  }
  return out;
}