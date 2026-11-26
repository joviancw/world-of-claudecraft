import { describe, expect, it } from 'vitest';
import { buildFriendAwardsHallEntries } from '../../server/friend_awards_hall_build';
import { routes } from '../../server/friend_awards_hall_routes';

describe('buildFriendAwardsHallEntries', () => {
  it('groups by account, sums counts, and sorts by award count', () => {
    const entries = buildFriendAwardsHallEntries([
      {
        accountId: 2,
        recipientName: 'Bob',
        id: 1,
        title: 'B1',
        description: '',
        giverName: 'Ann',
        alertSoundStorageKey: null,
        createdAt: 1,
      },
      {
        accountId: 1,
        recipientName: 'Al',
        id: 2,
        title: 'A1',
        description: '',
        giverName: 'Cy',
        alertSoundStorageKey: null,
        createdAt: 2,
      },
      {
        accountId: 2,
        recipientName: 'Bob',
        id: 3,
        title: 'B2',
        description: '',
        giverName: 'Dee',
        alertSoundStorageKey: null,
        createdAt: 3,
      },
    ]);
    expect(entries.map((e) => e.accountId)).toEqual([2, 1]);
    expect(entries[0].awardCount).toBe(2);
    expect(entries[0].displayName).toBe('Bob');
    expect(entries[1].awardCount).toBe(1);
  });

  it('joins character names for one account with multiple recipients', () => {
    const entries = buildFriendAwardsHallEntries([
      {
        accountId: 5,
        recipientName: 'Zed',
        id: 4,
        title: 'Z',
        description: '',
        giverName: 'Q',
        alertSoundStorageKey: null,
        createdAt: 4,
      },
      {
        accountId: 5,
        recipientName: 'Amy',
        id: 5,
        title: 'A',
        description: '',
        giverName: 'Q',
        alertSoundStorageKey: null,
        createdAt: 5,
      },
    ]);
    expect(entries[0].displayName).toBe('Amy, Zed');
    expect(entries[0].awards).toHaveLength(2);
  });
});

describe('friend awards hall route', () => {
  it('registers GET /api/friend-awards/hall', () => {
    expect(routes.some((r) => r.method === 'GET' && r.path === '/api/friend-awards/hall')).toBe(
      true,
    );
  });
});