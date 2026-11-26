import { describe, expect, it } from 'vitest';
import { filterRealmActivityForShell } from '../src/ui/custom_award_realm_activity';
import type { CustomAwardInboxRow } from '../src/world_api/deeds';

const row = (recipientCharacterId: number): CustomAwardInboxRow => ({
  id: 1,
  title: 'Hero',
  description: 'Nice',
  giverName: 'Giver',
  recipientName: 'Bob',
  recipientCharacterId,
  recipientAccountId: 99,
  recipientPortraitUpdatedAt: null,
  createdAt: 1,
});

describe('filterRealmActivityForShell', () => {
  it('drops rows for owned characters so the home inbox is the sole earn toast', () => {
    expect(filterRealmActivityForShell([row(2), row(9)], [1, 2])).toEqual([row(9)]);
  });
});