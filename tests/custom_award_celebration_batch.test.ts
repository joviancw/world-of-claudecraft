import { describe, expect, it } from 'vitest';
import { customAwardAnnouncementManyMessage } from '../src/sim/custom_award_messages';
import {
  celebrationRecipientIncludes,
  collapseCustomAwardCelebrationRows,
} from '../src/ui/custom_award_celebration_batch';
import { parseCustomAwardAnnouncement } from '../src/ui/custom_award_log_feedback';
import type { CustomAwardInboxRow } from '../src/world_api/deeds';

describe('multi grant celebration collapse', () => {
  it('parses a multi-recipient announcement line', () => {
    const line = customAwardAnnouncementManyMessage(['Amy', 'Bob'], 'Hero', 'Giver');
    expect(parseCustomAwardAnnouncement(line)).toEqual({
      recipient: 'Amy and Bob',
      title: 'Hero',
      giver: 'Giver',
    });
  });

  it('matches a player inside a conjunction recipient label', () => {
    expect(celebrationRecipientIncludes('Amy and Bob', 'Amy')).toBe(true);
    expect(celebrationRecipientIncludes('Amy, Bob, and Carol', 'Bob')).toBe(true);
    expect(celebrationRecipientIncludes('Amy and Bob', 'Carl')).toBe(false);
  });

  it('merges activity rows from the same batch window', () => {
    const base = {
      title: 'Hero',
      description: '',
      giverName: 'Giver',
      recipientCharacterId: 1,
      recipientAccountId: 1,
      createdAt: 100,
    } satisfies Omit<CustomAwardInboxRow, 'id' | 'recipientName'>;
    const rows: CustomAwardInboxRow[] = [
      { ...base, id: 1, recipientName: 'Amy' },
      { ...base, id: 2, recipientName: 'Bob', recipientCharacterId: 2 },
    ];
    const out = collapseCustomAwardCelebrationRows(rows);
    expect(out).toHaveLength(1);
    expect(out[0].recipientName).toBe('Amy and Bob');
  });
});