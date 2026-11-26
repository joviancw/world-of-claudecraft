// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { buildCustomAwardVisibilityField } from '../src/ui/custom_award_visibility_field';
import { t } from '../src/ui/i18n';

describe('buildCustomAwardVisibilityField', () => {
  it('offers three visibility choices and reports picks', () => {
    const picked: string[] = [];
    const field = buildCustomAwardVisibilityField(document, 'full', 'Honor', (next) =>
      picked.push(next),
    );
    const select = field.querySelector('select');
    if (!select) throw new Error('expected select');
    expect([...select.options].map((o) => o.textContent)).toEqual([
      t('hudChrome.customAward.visibilityFull'),
      t('hudChrome.customAward.visibilityTitleOnly'),
      t('hudChrome.customAward.visibilitySecret'),
    ]);
    select.value = 'title_only';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(picked).toEqual(['title_only']);
  });
});