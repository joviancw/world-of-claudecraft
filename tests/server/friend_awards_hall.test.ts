import { describe, expect, it } from 'vitest';
import { buildFriendAwardsHallEntries } from '../../server/friend_awards_hall_build';
import { routes } from '../../server/friend_awards_hall_routes';

describe('buildFriendAwardsHallEntries', () => {
  it('groups by account, sums counts, and sorts by award count', () => {
    const entries = buildFriendAwardsHallEntries([
      {
        accountId: 2,
        recipientName: 'Bob',
        accountAlias: 'Bob',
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
        accountAlias: 'Al',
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
        accountAlias: 'Bob',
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

  it('uses the account alias when characters on one account differ', () => {
    const entries = buildFriendAwardsHallEntries([
      {
        accountId: 5,
        recipientName: 'Zed',
        accountAlias: 'ZenAccount',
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
        accountAlias: 'ZenAccount',
        id: 5,
        title: 'A',
        description: '',
        giverName: 'Q',
        alertSoundStorageKey: null,
        createdAt: 5,
      },
    ]);
    expect(entries[0].displayName).toBe('ZenAccount');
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