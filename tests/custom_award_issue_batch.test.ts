import { describe, expect, it } from 'vitest';
import { parseCustomAwardIssueBatchResult } from '../src/net/custom_award_issue_batch';

describe('parseCustomAwardIssueBatchResult', () => {
  it('parses a legacy single-recipient success body', () => {
    const batch = parseCustomAwardIssueBatchResult({
      ok: true,
      recipient: 'Amy',
      recipientAccountId: 3,
    });
    expect(batch.issued).toEqual([{ recipientName: 'Amy', reveal: expect.any(Object) }]);
    expect(batch.failed).toEqual([]);
  });

  it('parses a multi-recipient success body', () => {
    const batch = parseCustomAwardIssueBatchResult({
      ok: true,
      issued: [
        { recipient: 'Amy', recipientAccountId: 1 },
        { recipient: 'Bob', recipientAccountId: 2 },
      ],
      failed: [{ recipient: 'Carl', code: 'custom_award.duplicate' }],
    });
    expect(batch.issued.map((r) => r.recipientName)).toEqual(['Amy', 'Bob']);
    expect(batch.failed[0]?.outcome).toBe('duplicate');
  });
});