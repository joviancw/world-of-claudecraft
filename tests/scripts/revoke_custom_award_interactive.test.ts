import { describe, expect, it } from 'vitest';
import { formatAwardMenuLine } from '../../scripts/revoke_custom_award_interactive';
import { LIST_ACTIVE_AWARDS_BY_RECIPIENT_SQL } from '../../server/custom_award_admin_revoke';

describe('LIST_ACTIVE_AWARDS_BY_RECIPIENT_SQL', () => {
  it('lists active grants for one recipient on a realm', () => {
    expect(LIST_ACTIVE_AWARDS_BY_RECIPIENT_SQL).toMatch(/NOT a\.rejected/);
    expect(LIST_ACTIVE_AWARDS_BY_RECIPIENT_SQL).toMatch(/lower\(r\.name\) = lower\(\$2\)/);
    expect(LIST_ACTIVE_AWARDS_BY_RECIPIENT_SQL).toMatch(/giver_name/);
  });
});

describe('formatAwardMenuLine', () => {
  it('shows id, title, and giver when present', () => {
    expect(
      formatAwardMenuLine(1, {
        id: 9,
        title: 'Hero',
        recipientName: 'Bob',
        giverName: 'Alice',
      }),
    ).toBe('  1. [id=9] Hero (from Alice)');
  });

  it('omits giver when unknown', () => {
    expect(
      formatAwardMenuLine(2, {
        id: 3,
        title: 'Patron',
        recipientName: 'Bob',
        giverName: null,
      }),
    ).toBe('  2. [id=3] Patron');
  });
});
