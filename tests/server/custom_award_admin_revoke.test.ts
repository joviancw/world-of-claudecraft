import { describe, expect, it } from 'vitest';
import {
  ADMIN_REVOKE_CUSTOM_AWARD_SQL,
  ADMIN_REVOKE_TITLE_KEY_SUFFIX,
  adminRevokedTitleKey,
} from '../../server/custom_award_admin_revoke';

describe('adminRevokedTitleKey', () => {
  it('namespaces the live key so the unique index allows a new issue', () => {
    const next = adminRevokedTitleKey(42, 'hero');
    expect(next).toBe(`hero${ADMIN_REVOKE_TITLE_KEY_SUFFIX}42`);
    expect(next).not.toBe('hero');
    expect(next).not.toMatch(/\0/);
  });
});

describe('ADMIN_REVOKE_CUSTOM_AWARD_SQL', () => {
  it('soft-revokes and rewrites title_key in one statement', () => {
    expect(ADMIN_REVOKE_CUSTOM_AWARD_SQL).toMatch(/rejected = true/);
    expect(ADMIN_REVOKE_CUSTOM_AWARD_SQL).toMatch(/title_key = a\.title_key \|\| \$3/);
    expect(ADMIN_REVOKE_CUSTOM_AWARD_SQL).toMatch(/NOT a\.rejected/);
    expect(ADMIN_REVOKE_CUSTOM_AWARD_SQL).toMatch(/a\.id = \$1/);
    expect(ADMIN_REVOKE_CUSTOM_AWARD_SQL).toMatch(/a\.realm = \$2/);
  });
});