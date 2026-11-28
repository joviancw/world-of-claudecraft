// The generated tab strip + panels the in-game host mounts. The website view
// carries the same markup statically in index.html and play.html (same classes
// and data-fa-tab / data-fa-panel hooks), so one hub drives both.

import { esc } from '../esc';
import { t } from '../i18n';
import { FRIEND_AWARDS_TABS, type FriendAwardsTab } from './host';

const TAB_LABEL_KEY: Record<FriendAwardsTab, Parameters<typeof t>[0]> = {
  browse: 'friendAwards.tabBrowse',
  authored: 'friendAwards.tabAuthored',
  earned: 'friendAwards.tabEarned',
  given: 'friendAwards.tabGiven',
  available: 'friendAwards.tabAvailable',
  sounds: 'friendAwards.tabSounds',
};

/** `sounds` adds the My sounds tab (website hosts that carry a userSounds source). */
export function friendAwardsShellHtml(opts: { sounds?: boolean } = {}): string {
  const shown = FRIEND_AWARDS_TABS.filter((tab) => tab !== 'sounds' || opts.sounds === true);
  const tabs = shown
    .map(
      (tab, i) =>
        `<button type="button" class="fa-tab" role="tab" data-fa-tab="${tab}" ` +
        `aria-selected="${i === 0}"${i === 0 ? '' : ' tabindex="-1"'}>${esc(t(TAB_LABEL_KEY[tab]))}</button>`,
    )
    .join('');
  const panels = shown
    .map(
      (tab, i) =>
        `<div class="fa-tab-panel" role="tabpanel" data-fa-panel="${tab}"${i === 0 ? '' : ' hidden'}></div>`,
    )
    .join('');
  return `<div class="fa-hub-tabs" role="tablist">${tabs}</div>${panels}`;
}
