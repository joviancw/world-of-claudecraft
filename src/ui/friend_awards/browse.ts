// Browse and Available tabs: the public achievements catalog, and the part of it
// the account has not earned yet.

import { esc } from '../esc';
import { wireFriendAwardCatalogClicks } from '../friend_award_detail_dialog';
import {
  earnedFriendAwardTitleKeys,
  filterAvailableFriendAwardCatalog,
} from '../friend_awards_available_core';
import { t } from '../i18n';
import { catalogCardHtml, catalogDetailFromEntry } from './catalog_cards';
import { watchCatalogSounds } from './catalog_sound_poll';
import type { FriendAwardsHubHost } from './host';

/** Both painters return a disposer for the clip-status poll (null when nothing polls). */
export async function paintBrowse(
  panel: HTMLElement,
  host: FriendAwardsHubHost,
): Promise<(() => void) | null> {
  panel.innerHTML = `<div class="fa-loading">${esc(t('friendAwards.catalogLoading'))}</div>`;
  const entries = await host.catalog();
  if (!entries) {
    panel.innerHTML = `<div class="fa-error">${esc(t('game.leaderboard.retry'))}</div>`;
    return null;
  }
  if (entries.length === 0) {
    panel.innerHTML = `<div class="fa-empty">${esc(t('friendAwards.catalogEmpty'))}</div>`;
    return null;
  }
  panel.innerHTML = `<div class="fa-catalog">${entries.map(catalogCardHtml).join('')}</div>`;
  const byId = new Map(entries.map((e) => [e.id, catalogDetailFromEntry(e)]));
  wireFriendAwardCatalogClicks(panel, byId, host.soundBase);
  return watchCatalogSounds(panel, host, entries, byId);
}

export async function paintAvailable(
  panel: HTMLElement,
  host: FriendAwardsHubHost,
): Promise<(() => void) | null> {
  panel.innerHTML = `<div class="fa-loading">${esc(t('friendAwards.catalogLoading'))}</div>`;
  const entries = await host.catalog();
  if (!entries) {
    panel.innerHTML = `<div class="fa-error">${esc(t('game.leaderboard.retry'))}</div>`;
    return null;
  }
  const signedIn = host.signedIn();
  const session = signedIn ? await host.session() : null;
  const earnedRows = session ? await session.awards.list() : null;
  const earned = earnedRows ? earnedFriendAwardTitleKeys(earnedRows) : new Set<string>();
  const available = filterAvailableFriendAwardCatalog(entries, earned);
  const doc = panel.ownerDocument;
  const wrap = doc.createElement('div');
  wrap.className = 'fa-available-wrap';
  const lead = doc.createElement('p');
  lead.className = 'fa-create-hint';
  lead.textContent = t('friendAwards.availableDesc');
  wrap.append(lead);
  if (!signedIn) {
    const guest = doc.createElement('p');
    guest.className = 'fa-create-hint';
    guest.textContent = t('friendAwards.availableGuestHint');
    wrap.append(guest);
  }
  if (available.length === 0) {
    const empty = doc.createElement('div');
    empty.className = 'fa-empty';
    empty.textContent = t('friendAwards.availableEmpty');
    wrap.append(empty);
    panel.replaceChildren(wrap);
    return null;
  }
  const grid = doc.createElement('div');
  grid.className = 'fa-catalog';
  grid.innerHTML = available.map(catalogCardHtml).join('');
  wrap.append(grid);
  panel.replaceChildren(wrap);
  const byId = new Map(available.map((e) => [e.id, catalogDetailFromEntry(e)]));
  wireFriendAwardCatalogClicks(wrap, byId, host.soundBase);
  return watchCatalogSounds(wrap, host, available, byId);
}
