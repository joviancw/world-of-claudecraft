import { describe, expect, it } from 'vitest';
import { listPublicCustomAwardsForRecipients } from '../../server/custom_awards_db';

describe('listPublicCustomAwardsForRecipients', () => {
  it('groups visible awards per recipient and caps each list', async () => {
    const rows = [
      { recipient_character_id: 2, title: 'Patch one', giver_name: 'Ann' },
      { recipient_character_id: 2, title: 'Patch two', giver_name: 'Bob' },
      { recipient_character_id: 3, title: 'Hero', giver_name: 'Cy', visibility: 'title_only' },
    ];
    const map = await listPublicCustomAwardsForRecipients(
      () =>
        ({
          query: async () => ({ rows }),
        }) as never,
      [2, 3],
      1,
    );
    // A row without a stored visibility reads as fully visible.
    expect(map.get(2)).toEqual([{ title: 'Patch one', giverName: 'Ann', visibility: 'full' }]);
    // title_only shows the title but not who gave it.
    expect(map.get(3)).toEqual([{ title: 'Hero', giverName: '', visibility: 'title_only' }]);
  });

  it('returns an empty map for an empty id list', async () => {
    const map = await listPublicCustomAwardsForRecipients(
      () => {
        throw new Error('should not query');
      },
      [],
    );
    expect(map.size).toBe(0);
  });
});