import { LEADERBOARD_MAX } from './leaderboard_page';

export interface PatchScoreboardRow {
  accountId: number;
  displayName: string;
  patchScore: number;
}

export interface PatchLeaderboardEntry {
  rank: number;
  accountId: number;
  displayName: string;
  patchScore: number;
}

/** Assign ranks with score desc, name asc, accountId asc ties (matches SQL order). */
export function buildPatchLeaderboardEntries(
  rows: readonly PatchScoreboardRow[],
): PatchLeaderboardEntry[] {
  const capped = rows.slice(0, LEADERBOARD_MAX);
  return capped.map((row, index) => ({
    rank: index + 1,
    accountId: row.accountId,
    displayName: row.displayName,
    patchScore: row.patchScore,
  }));
}