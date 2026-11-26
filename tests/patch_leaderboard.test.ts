import { describe, expect, it } from 'vitest';
import { buildPatchLeaderboardEntries } from '../src/sim/patch_leaderboard';

describe('buildPatchLeaderboardEntries', () => {
  it('assigns ranks in order', () => {
    const rows = buildPatchLeaderboardEntries([
      { accountId: 2, displayName: 'Bravo', patchScore: 3 },
      { accountId: 1, displayName: 'Alpha', patchScore: 5 },
    ]);
    expect(rows[0]).toMatchObject({ rank: 1, accountId: 2, patchScore: 3 });
    expect(rows[1]).toMatchObject({ rank: 2, accountId: 1, patchScore: 5 });
  });
});