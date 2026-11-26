// The offline daily-rewards board: always empty, paged like the server's.

import type { DailyRewardLeaderboardPage } from '../world_api';

export function offlineDailyRewardLeaderboard(
  page: number,
  pageSize: number,
): Promise<DailyRewardLeaderboardPage> {
  return Promise.resolve({
    day: '1970-01-01',
    leaders: [],
    page: Math.max(0, Math.floor(page)),
    pageCount: 1,
    total: 0,
    pageSize,
  });
}
