import { accountPortraitUrl } from './account_portrait_url';
import { esc } from './esc';
import { t } from './i18n';

export function accountPortraitChipHtml(
  accountId: number,
  updatedAt: number | null | undefined,
  base = '',
): string {
  const url = accountPortraitUrl(base, accountId, updatedAt);
  if (!url) {
    return `<span class="account-portrait-chip account-portrait-chip--empty" aria-hidden="true"></span>`;
  }
  const label = t('friendAwards.portraitViewFull');
  return (
    `<button type="button" class="account-portrait-chip portrait-chip portrait-sm" ` +
    `data-portrait-url="${esc(url)}" aria-label="${esc(label)}">` +
    `<span class="portrait-ring">` +
    `<img class="portrait-img" src="${esc(url)}" alt="" loading="lazy" decoding="async" draggable="false" />` +
    `</span></button>`
  );
}
