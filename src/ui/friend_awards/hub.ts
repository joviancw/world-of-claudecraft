// The Friend Awards hub controller: tabs (browse, my creations, earned,
// given out, available to earn, and on the website my sounds) over one root. Tabs and panels are found by
// data-fa-tab / data-fa-panel, so the website view (static ids) and the in-game
// Book of Deeds (generated shell) mount the very same hub. All state is per
// instance: two mounted hubs never share anything.

import { paintAuthored } from './authored';
import { paintAvailable, paintBrowse } from './browse';
import { FRIEND_AWARDS_TABS, type FriendAwardsHubHost, type FriendAwardsTab } from './host';
import { paintEarned, paintGiven } from './lists';
import { paintSounds } from './sounds';

export class FriendAwardsHub {
  private active: FriendAwardsTab = 'browse';
  private disposeAuthored: (() => void) | null = null;
  // A reload or tab switch that lands after a newer one must not paint over it.
  private paintSeq = 0;

  constructor(
    private readonly root: HTMLElement,
    private readonly host: FriendAwardsHubHost,
  ) {
    for (const tab of FRIEND_AWARDS_TABS) {
      this.tabButton(tab)?.addEventListener('click', () => this.show(tab));
    }
  }

  get tab(): FriendAwardsTab {
    return this.active;
  }

  /** Switch to a tab and (re)load it. */
  show(tab: FriendAwardsTab): void {
    this.active = tab;
    this.syncTabs();
    this.load(tab);
  }

  /** Reload whichever tab is showing (a fresh open of the window). */
  reload(): void {
    this.show(this.active);
  }

  /** Stop background work (the clip-status polls); the DOM stays. */
  dispose(): void {
    this.paintSeq++;
    this.disposeAuthored?.();
    this.disposeAuthored = null;
  }

  private tabButton(tab: FriendAwardsTab): HTMLElement | null {
    return this.root.querySelector<HTMLElement>(`[data-fa-tab="${tab}"]`);
  }

  private panel(tab: FriendAwardsTab): HTMLElement | null {
    return this.root.querySelector<HTMLElement>(`[data-fa-panel="${tab}"]`);
  }

  private syncTabs(): void {
    for (const key of FRIEND_AWARDS_TABS) {
      const on = key === this.active;
      this.panel(key)?.toggleAttribute('hidden', !on);
      const btn = this.tabButton(key);
      btn?.setAttribute('aria-selected', String(on));
      btn?.setAttribute('tabindex', on ? '0' : '-1');
    }
  }

  private load(tab: FriendAwardsTab): void {
    const seq = ++this.paintSeq;
    this.disposeAuthored?.();
    this.disposeAuthored = null;
    const panel = this.panel(tab);
    if (!panel) return;
    const finish = (dispose: (() => void) | null): void => {
      if (seq === this.paintSeq) this.disposeAuthored = dispose;
      else dispose?.();
    };
    switch (tab) {
      case 'browse':
        void paintBrowse(panel, this.host).then(finish);
        break;
      case 'available':
        void paintAvailable(panel, this.host).then(finish);
        break;
      case 'earned':
        void paintEarned(panel, this.host).then(finish);
        break;
      case 'given':
        void paintGiven(panel, this.host).then(finish);
        break;
      case 'authored':
        void paintAuthored(panel, this.host).then(finish);
        break;
      case 'sounds':
        void paintSounds(panel, this.host).then(finish);
        break;
    }
  }
}
