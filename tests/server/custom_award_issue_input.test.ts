import { describe, expect, it } from 'vitest';
import { parseIssueRecipientLabels } from '../../server/custom_award_issue_input';

describe('parseIssueRecipientLabels', () => {
  it('reads a single recipient string', () => {
    expect(parseIssueRecipientLabels({ recipient: '  Amy ' })).toEqual(['Amy']);
  });

  it('dedupes a recipients array case-insensitively', () => {
    expect(
      parseIssueRecipientLabels({ recipients: ['Amy', ' amy ', 'Bob', 1, ''] }),
    ).toEqual(['Amy', 'Bob']);
  });
});