import { describe, expect, it } from 'vitest';
import {
  LIST_CUSTOM_AWARD_RECIPIENT_NAMES_FOR_ACCOUNT_SQL,
  LIST_CUSTOM_AWARD_RECIPIENT_NAMES_SQL,
} from '../../server/custom_award_recipients_db';

describe('custom award recipient names SQL', () => {
  it('lists every other character on the giver realm (legacy character anchor)', () => {
    expect(LIST_CUSTOM_AWARD_RECIPIENT_NAMES_SQL).toMatch(/JOIN characters c ON c\.realm = g\.realm/);
    expect(LIST_CUSTOM_AWARD_RECIPIENT_NAMES_SQL).toMatch(/c\.account_id <> g\.account_id/);
    expect(LIST_CUSTOM_AWARD_RECIPIENT_NAMES_SQL).toMatch(/WHERE g\.id = \$1/);
  });

  it('lists every character outside the giver account', () => {
    expect(LIST_CUSTOM_AWARD_RECIPIENT_NAMES_FOR_ACCOUNT_SQL).toMatch(/c\.account_id <> \$2/);
  });
});