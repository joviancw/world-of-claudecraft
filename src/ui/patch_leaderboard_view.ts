import type { PatchLeaderboardPage } from '../sim/leaderboard_page';
import type { PatchLeaderboardEntry } from '../world_api';
import type { LeaderboardPager } from './leaderboard_view';

export interface PatchLeaderboardRow {
  rank: number;
  accountId: number;
  displayName: string;
  patchScore: number;
  me: boolean;
}

export type PatchLeaderboardView =
  | { kind: 'error' }
  | { kind: 'empty' }
  | {
      kind: 'ranked';
      page: number;
      pageCount: number;
      rows: PatchLeaderboardRow[];
      pager: LeaderboardPager | null;
    };

export type PatchLeaderboardInput =
  | { kind: 'error' }
  | { kind: 'page'; page: PatchLeaderboardPage; viewerAccountId?: number | null };

export function buildPatchLeaderboardView(input: PatchLeaderboardInput): PatchLeaderboardView {
  if (input.kind === 'error') return { kind: 'error' };
  const page = input.page;
  const viewer = input.viewerAccountId ?? null;
  const entries = page.leaders ?? [];
  if (entries.length === 0 && page.total === 0) return { kind: 'empty' };
  const rows: PatchLeaderboardRow[] = entries.map((e: PatchLeaderboardEntry) => ({
    rank: e.rank,
    accountId: e.accountId,
    displayName: e.displayName,
    patchScore: e.patchScore,
    me: viewer !== null && e.accountId === viewer,
  }));
  const pager: LeaderboardPager | null =
    page.pageCount <= 1
      ? null
      : {
          page: page.page,
          pageCount: page.pageCount,
          prevDisabled: page.page <= 0,
          nextDisabled: page.page >= page.pageCount - 1,
        };
  return {
    kind: 'ranked',
    page: page.page,
    pageCount: page.pageCount,
    rows,
    pager,
  };
}
