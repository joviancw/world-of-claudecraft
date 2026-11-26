// Dropdown for how an earned friend award appears to others (full, title only, hidden).

import {
  CUSTOM_AWARD_VISIBILITYS,
  type CustomAwardVisibility,
  parseCustomAwardVisibility,
} from '../sim/custom_award_visibility';
import { customAwardVisibilityLabelKey } from './custom_awards_view';
import { t } from './i18n';

export function buildCustomAwardVisibilityField(
  doc: Document,
  visibility: CustomAwardVisibility,
  titleForAria: string,
  onPick: (next: CustomAwardVisibility) => void,
  labelKey: 'hudChrome.customAward.visibilityField' | 'hudChrome.customAward.templatesDefaultVisibilityField' = 'hudChrome.customAward.visibilityField',
  optionLabelKey: (
    option: CustomAwardVisibility,
  ) => Parameters<typeof t>[0] = customAwardVisibilityLabelKey,
): HTMLElement {
  const wrap = doc.createElement('div');
  wrap.className = 'custom-award-visibility-field';
  const label = doc.createElement('span');
  label.className = 'custom-award-visibility-field__label';
  label.textContent = t(labelKey);
  const select = doc.createElement('select');
  select.className = 'custom-award-visibility-field__select';
  select.setAttribute(
    'aria-label',
    t('hudChrome.customAward.visibilityAria', { title: titleForAria }),
  );
  for (const option of CUSTOM_AWARD_VISIBILITYS) {
    const opt = doc.createElement('option');
    opt.value = option;
    opt.textContent = t(optionLabelKey(option));
    if (option === visibility) opt.selected = true;
    select.append(opt);
  }
  select.addEventListener('change', () => {
    const next = parseCustomAwardVisibility(select.value);
    if (!next || next === visibility) {
      select.value = visibility;
      return;
    }
    onPick(next);
  });
  wrap.append(label, select);
  return wrap;
}
