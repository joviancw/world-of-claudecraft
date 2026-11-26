import { describe, expect, it } from 'vitest';
import {
  parseCustomAwardInboxBody,
} from '../src/net/custom_award_inbox_client';

describe('parseCustomAwardInboxBody', () => {
  it('dedupes invalid rows and keeps newest ids', () => {
    expect(parseCustomAwardInboxBody({ enabled: false, awards: [] })).toBeNull();
    const rows = parseCustomAwardInboxBody({
      enabled: true,
      awards: [
        {
          id: 3,
          title: 'MVP',
          description: '',
          giverName: 'A',
          recipientName: 'B',
          recipientCharacterId: 9,
          recipientAccountId: 42,
          recipientPortraitUpdatedAt: 1_700_000_000_000,
          createdAt: 1,
        },
        { id: 'bad' },
      ],
    });
    expect(rows).toEqual([
      {
        id: 3,
        title: 'MVP',
        description: '',
        giverName: 'A',
        recipientName: 'B',
        recipientCharacterId: 9,
        recipientAccountId: 42,
        recipientPortraitUpdatedAt: 1_700_000_000_000,
        createdAt: 1,
      },
    ]);
  });
});