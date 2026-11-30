import { describe, expect, it, vi } from 'vitest';
import {
  customAwardCelebrateAuthFromWorld,
  handleFriendAwardChatLog,
  matchCustomAwardAnnouncement,
} from '../src/ui/custom_award_celebrate_fetch';
import type { CustomAwardInboxRow } from '../src/world_api/deeds';
import type { IWorld } from '../src/world_api';

const parts = { recipient: 'Bob', title: 'Hero', giver: 'Ann' };

const row: CustomAwardInboxRow = {
  id: 12,
  title: 'Hero',
  description: 'Nice',
  giverName: 'Ann',
  recipientName: 'Bob',
  recipientCharacterId: 3,
  recipientAccountId: 9,
  recipientPortraitUpdatedAt: null,
  createdAt: 1,
  alertSoundUrl: '/api/friend-awards/sounds/7-a.mp3',
  imageUrl: '/api/friend-awards/images/7-0123456789abcdef.png',
};

describe('matchCustomAwardAnnouncement', () => {
  it('matches the realm chat line fields exactly', () => {
    expect(matchCustomAwardAnnouncement(row, parts)).toBe(true);
    expect(matchCustomAwardAnnouncement({ ...row, title: 'Other' }, parts)).toBe(false);
  });
});

describe('customAwardCelebrateAuthFromWorld', () => {
  it('returns null offline', () => {
    expect(
      customAwardCelebrateAuthFromWorld({ customAwards: null } as unknown as IWorld),
    ).toBeNull();
  });

  it('reads token, base, and username from the online client world', () => {
    const auth = customAwardCelebrateAuthFromWorld({
      customAwards: {},
      token: 'tok',
      base: 'https://realm.test',
      username: 'jovi',
      characterId: 5,
    } as unknown as IWorld);
    expect(auth).toEqual({
      token: 'tok',
      base: 'https://realm.test',
      username: 'jovi',
      characterId: 5,
    });
  });
});

describe('handleFriendAwardChatLog', () => {
  it('suppresses default achievement sound for unlock lines', () => {
    const line = 'ACHIEVEMENT UNLOCKED! Bob has earned "Hero"! Awarded by Ann.';
    const unlocked = vi.fn();
    const online = { customAwards: {} } as unknown as IWorld;
    const handled = handleFriendAwardChatLog(
      line,
      online,
      {
        row: () => false,
        unlocked,
        issuedLine: vi.fn(),
        refreshDeeds: vi.fn(),
        suppressingSentLine: false,
      },
      'Bob',
      vi.fn(),
      (l) => l,
    );
    expect(handled).toBe(true);
    expect(unlocked).not.toHaveBeenCalled();
  });

  it('does not issue a URL-less giver celebration when online', () => {
    const issuedLine = vi.fn();
    const online = { customAwards: {} } as unknown as IWorld;
    handleFriendAwardChatLog(
      'You awarded "Hero" to Bob.',
      online,
      {
        row: () => false,
        unlocked: vi.fn(),
        issuedLine,
        refreshDeeds: vi.fn(),
        suppressingSentLine: false,
      },
      'Ann',
      vi.fn(),
      (l) => l,
    );
    expect(issuedLine).not.toHaveBeenCalled();
  });
});