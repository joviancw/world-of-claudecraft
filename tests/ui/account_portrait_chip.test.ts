import { describe, expect, it } from 'vitest';
import { accountPortraitChipHtml } from '../../src/ui/account_portrait_chip';

describe('accountPortraitChipHtml', () => {
  it('emits empty span for invalid account id', () => {
    const html = accountPortraitChipHtml(0, null, 'https://example.test');
    expect(html).toContain('account-portrait-chip--empty');
    expect(html).not.toContain('data-portrait-url');
  });

  it('emits chip without cache bust when updatedAt is null', () => {
    const html = accountPortraitChipHtml(2, null, 'https://example.test');
    expect(html).toContain('data-portrait-url=');
    expect(html).not.toContain('?v=');
  });

  it('emits clickable chip with cache bust when portrait exists', () => {
    const html = accountPortraitChipHtml(3, 1_700_000_000_000, 'https://example.test');
    expect(html).toContain('data-portrait-url=');
    expect(html).toContain('v=1700000000000');
    expect(html).toContain('<img');
  });
});