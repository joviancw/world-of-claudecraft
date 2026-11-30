// Replaces the crest placeholder on an already painted card or row once its award
// art is stored (or drops it when generation gave up), without repainting the list.

import {
  createFriendAwardArt,
  type FriendAwardArtSource,
  type FriendAwardArtVariant,
} from '../friend_award_art';

/** Ids whose art is still generating. */
export function pendingArtIds(
  entries: readonly ({ id: number } & FriendAwardArtSource)[],
): Set<number> {
  return new Set(entries.filter((e) => e.imagePending === true).map((e) => e.id));
}

export function swapFriendAwardArt(
  container: HTMLElement,
  source: FriendAwardArtSource,
  variant: FriendAwardArtVariant,
): void {
  const old = container.querySelector<HTMLElement>(':scope > [data-fa-art]');
  const fresh = createFriendAwardArt(container.ownerDocument, source, variant);
  if (fresh && old) old.replaceWith(fresh);
  else if (fresh) container.prepend(fresh);
  else old?.remove();
}
