import { describe, expect, it } from 'vitest';
import {
  friendAwardSpotlightHonours,
  isFriendAwardHonour,
} from '../src/sim/content/realm_builder_friend_award_spotlight';

describe('friendAwardSpotlightHonours', () => {
  it('maps newest awards to monument honours with award metadata', () => {
    const honours = friendAwardSpotlightHonours([
      {
        recipientName: 'Wren Ashdown',
        awardTitle: 'Lantern Hero',
        giverName: 'Isolde Vane',
        createdAtMs: Date.UTC(2026, 8, 14, 12, 0, 0),
      },
    ]);
    expect(honours).toHaveLength(1);
    expect(honours[0]?.name).toBe('Wren Ashdown');
    expect(honours[0]?.awardTitle).toBe('Lantern Hero');
    expect(honours[0]?.giverName).toBe('Isolde Vane');
    expect(honours[0]?.month).toBe(9);
    expect(isFriendAwardHonour(honours[0]!)).toBe(true);
  });
});