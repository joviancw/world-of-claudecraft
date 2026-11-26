import { describe, expect, it } from 'vitest';
import {
  earnedFriendAwardTitleKeys,
  filterAvailableFriendAwardCatalog,
} from '../src/ui/friend_awards_available_core';
import type { CustomAwardCatalogEntry } from '../src/world_api/deeds';

const catalog = (id: number, title: string, exhausted = false): CustomAwardCatalogEntry => ({
  id,
  title,
  description: 'Desc',
  authorName: 'Anna',
  maxGrants: 2,
  grantsUsed: exhausted ? 2 : 0,
  exhausted,
  createdAt: 1,
});

describe('filterAvailableFriendAwardCatalog', () => {
  it('drops exhausted and already earned titles', () => {
    const earned = earnedFriendAwardTitleKeys([{ title: 'Hero' }]);
    const out = filterAvailableFriendAwardCatalog(
      [catalog(1, 'Hero'), catalog(2, 'Fresh'), catalog(3, 'Gone', true)],
      earned,
    );
    expect(out.map((e) => e.title)).toEqual(['Fresh']);
  });
});