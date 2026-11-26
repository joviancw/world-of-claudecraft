import { describe, expect, it } from 'vitest';
import { filterInboxForCharacter } from '../src/ui/custom_award_game_inbox';
import type { CustomAwardInboxRow } from '../src/world_api/deeds';

const row = (id: number, recipientCharacterId: number): CustomAwardInboxRow => ({
  id,
  title: 'Hero',
  description: 'Nice',
  giverName: 'Giver',
  recipientName: 'Bob',
  recipientCharacterId,
  recipientAccountId: 99,
  recipientPortraitUpdatedAt: null,
  createdAt: 1,
});

describe('filterInboxForCharacter', () => {
  it('keeps only rows for the active character', () => {
    expect(filterInboxForCharacter([row(1, 10), row(2, 11), row(3, 10)], 10)).toEqual([
      row(1, 10),
      row(3, 10),
    ]);
  });
});