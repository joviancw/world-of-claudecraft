import { describe, expect, it } from 'vitest';
import {
  effectiveAccountAlias,
  normalizeAccountAliasInput,
} from '../src/sim/account_public_label';
import { validateAccountAliasCandidate } from '../server/account_alias';
import { accountAliasBesideNameHtml } from '../src/ui/account_alias_badge';

describe('account public label', () => {
  it('defaults to the login name when alias is blank', () => {
    expect(effectiveAccountAlias('LoginUser', null)).toBe('LoginUser');
    expect(effectiveAccountAlias('LoginUser', '   ')).toBe('LoginUser');
  });

  it('trims stored aliases', () => {
    expect(normalizeAccountAliasInput('  Hero_1  ')).toBe('Hero_1');
    expect(effectiveAccountAlias('LoginUser', 'Hero_1')).toBe('Hero_1');
  });
});

describe('validateAccountAliasCandidate', () => {
  it('allows clearing the alias', () => {
    expect(validateAccountAliasCandidate('')).toBe(null);
    expect(validateAccountAliasCandidate('   ')).toBe(null);
  });

  it('rejects invalid shapes', () => {
    expect(validateAccountAliasCandidate('a')).toBe('invalid');
  });
});

describe('accountAliasBesideNameHtml', () => {
  it('shows the alias beside the top three names', () => {
    const html = accountAliasBesideNameHtml('Bob', 'BobAcct', 2);
    expect(html).toContain('Bob');
    expect(html).toContain('hs-account-alias');
    expect(html).toContain('BobAcct');
  });

  it('omits the alias after rank three', () => {
    expect(accountAliasBesideNameHtml('Bob', 'BobAcct', 4)).not.toContain('hs-account-alias');
  });
});