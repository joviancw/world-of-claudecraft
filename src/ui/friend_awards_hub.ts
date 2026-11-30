// Website entry for the Friend Awards view (#friend-awards-view in index.html and
// play.html). The hub itself lives in ./friend_awards/; this only mounts it over
// the static shell and keeps one instance per page.

import type { Api } from '../net/online';
import { FriendAwardsHub, type FriendAwardsTab, webFriendAwardsHost } from './friend_awards';

export type { FriendAwardsTab };

let siteHub: FriendAwardsHub | null = null;

export function resetFriendAwardsSiteHub(): void {
  siteHub?.dispose();
  siteHub = null;
}

function hubRoot(): HTMLElement | null {
  const section = document.getElementById('friend-awards-view');
  if (!section) return null;
  // index.html / play.html keep tabs and panels under .fa-panel, not on the section.
  return section.querySelector<HTMLElement>('.fa-panel') ?? section;
}

function hubFor(api: Api): FriendAwardsHub | null {
  const root = hubRoot();
  if (!root) return null;
  // The Api object is a long-lived singleton; the host reads its token live.
  siteHub ??= new FriendAwardsHub(root, webFriendAwardsHost(api));
  return siteHub;
}

export function switchFriendAwardsTab(tab: FriendAwardsTab, api: Api): void {
  hubFor(api)?.show(tab);
}

export async function openFriendAwardsHub(
  api: Api,
  tab: FriendAwardsTab = 'browse',
): Promise<void> {
  switchFriendAwardsTab(tab, api);
}
