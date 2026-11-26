// Keeps the catalog cards in step with the realm's alert-clip picking: while any
// card still shows the spinner it re-reads the catalog, swaps the spinner for the
// ready note, and hands the card's detail the fresh clip url so opening it plays
// the sound without a page refresh.

import type { CustomAwardCatalogEntry } from '../../world_api/deeds';
import type { FriendAwardCatalogDetail } from '../friend_award_detail_dialog';
import { catalogDetailFromEntry } from './catalog_cards';
import {
  catalogSoundBadgeHtml,
  newlyReadyCatalogSoundIds,
  pendingCatalogSoundIds,
} from './catalog_sound_state_core';
import type { FriendAwardsHubHost } from './host';

export const CATALOG_SOUND_POLL_MS = 3000;
const MAX_POLLS = 120;

/** Returns a disposer; a no-op when nothing is picking. */
export function watchCatalogSounds(
  root: HTMLElement,
  host: FriendAwardsHubHost,
  entries: readonly CustomAwardCatalogEntry[],
  details: Map<number, FriendAwardCatalogDetail>,
): () => void {
  let pending = pendingCatalogSoundIds(entries);
  if (pending.size === 0) return () => {};
  let stopped = false;
  let polls = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const settle = (next: readonly CustomAwardCatalogEntry[]): void => {
    const ready = newlyReadyCatalogSoundIds(pending, next);
    for (const entry of next) {
      if (!pending.has(entry.id)) continue;
      const card = root.querySelector<HTMLElement>(`[data-catalog-id="${entry.id}"]`);
      const badge = card?.querySelector<HTMLElement>('[data-fa-sound]');
      if (ready.has(entry.id)) {
        details.set(entry.id, catalogDetailFromEntry(entry));
        badge?.replaceWith(htmlToElement(root.ownerDocument, catalogSoundBadgeHtml('ready')));
      } else if (entry.alertSoundStatus !== 'pending') {
        badge?.remove(); // failed: nothing to play, so no badge
      }
    }
    pending = pendingCatalogSoundIds(next.filter((e) => pending.has(e.id)));
  };

  const tick = async (): Promise<void> => {
    timer = null;
    if (stopped || !root.isConnected) return;
    polls++;
    const next = await host.catalog();
    if (stopped || !root.isConnected) return;
    if (next) settle(next);
    if (pending.size > 0 && polls < MAX_POLLS)
      timer = setTimeout(() => void tick(), CATALOG_SOUND_POLL_MS);
  };
  timer = setTimeout(() => void tick(), CATALOG_SOUND_POLL_MS);

  return () => {
    stopped = true;
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
}

function htmlToElement(doc: Document, html: string): HTMLElement {
  const tpl = doc.createElement('template');
  tpl.innerHTML = html;
  return tpl.content.firstElementChild as HTMLElement;
}
