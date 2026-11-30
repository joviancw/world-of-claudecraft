// Pure aggregation for the public friend-awards hall: SQL rows grouped by account,
// sorted by award count (then account label).

import type { FriendAwardImageFields } from './friend_award_image_wire';

export interface FriendAwardsHallSourceRow {
  accountId: number;
  recipientName: string;
  id: number;
  title: string;
  description: string;
  giverName: string;
  alertSoundStorageKey: string | null;
  image?: FriendAwardImageFields;
  createdAt: number;
}

export interface FriendAwardsHallAward {
  id: number;
  title: string;
  description: string;
  giverName: string;
  recipientName: string;
  alertSoundStorageKey: string | null;
  image?: FriendAwardImageFields;
  createdAt: number;
}

export interface FriendAwardsHallEntry {
  accountId: number;
  displayName: string;
  awardCount: number;
  awards: FriendAwardsHallAward[];
}

export function buildFriendAwardsHallEntries(
  rows: readonly FriendAwardsHallSourceRow[],
): FriendAwardsHallEntry[] {
  const byAccount = new Map<number, FriendAwardsHallEntry>();
  for (const row of rows) {
    const accountId = row.accountId;
    if (!Number.isSafeInteger(accountId) || accountId <= 0) continue;
    const title = row.title.trim();
    const giverName = row.giverName.trim();
    const recipientName = row.recipientName.trim();
    if (!title || !recipientName) continue;
    let entry = byAccount.get(accountId);
    if (!entry) {
      entry = { accountId, displayName: '', awardCount: 0, awards: [] };
      byAccount.set(accountId, entry);
    }
    entry.awards.push({
      id: row.id,
      title,
      description: row.description.trim(),
      giverName,
      recipientName,
      alertSoundStorageKey: row.alertSoundStorageKey,
      ...(row.image ? { image: row.image } : {}),
      createdAt: row.createdAt,
    });
    entry.awardCount += 1;
  }
  for (const entry of byAccount.values()) {
    const names = [...new Set(entry.awards.map((a) => a.recipientName))].sort((a, b) =>
      a.localeCompare(b),
    );
    entry.displayName = names.join(', ');
  }
  return [...byAccount.values()].sort((a, b) => {
    if (b.awardCount !== a.awardCount) return b.awardCount - a.awardCount;
    return a.displayName.localeCompare(b.displayName);
  });
}