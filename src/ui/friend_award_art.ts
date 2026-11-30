// Friend-award art for every surface (reveal, detail dialog, catalog cards, list
// rows): the generated image once it is stored, the golden crest while it is still
// generating, and nothing for awards that never had an image (their existing look).

import { esc } from './esc';
import { resolveFriendAwardImageUrl } from './friend_award_image_url';

/** Book-style golden deed art (same family as friend-award promos). */
export const FRIEND_AWARD_CREST_ART = '/ui/deeds/dgn_drowned_temple_heroic.webp';

export interface FriendAwardArtSource {
  imageUrl?: string;
  imagePending?: boolean;
}

export type FriendAwardArtVariant = 'card' | 'row' | 'detail';

export interface FriendAwardArt {
  src: string;
  /** False while the crest stands in for art that is still generating. */
  generated: boolean;
}

export function friendAwardArt(source: FriendAwardArtSource, base = ''): FriendAwardArt | null {
  const url = resolveFriendAwardImageUrl(source.imageUrl, base);
  if (url) return { src: url, generated: true };
  return source.imagePending ? { src: FRIEND_AWARD_CREST_ART, generated: false } : null;
}

function artClass(variant: FriendAwardArtVariant, art: FriendAwardArt): string {
  return `fa-art fa-art--${variant}${art.generated ? '' : ' fa-art--pending'}`;
}

/** Markup for list rows and cards; empty for awards without art. */
export function friendAwardArtHtml(
  source: FriendAwardArtSource,
  variant: FriendAwardArtVariant,
  base = '',
): string {
  const art = friendAwardArt(source, base);
  if (!art) return '';
  return (
    `<span class="${artClass(variant, art)}" data-fa-art="${art.generated ? 'image' : 'pending'}" aria-hidden="true">` +
    `<img class="fa-art__img" src="${esc(art.src)}" alt="" loading="lazy" decoding="async" draggable="false">` +
    `</span>`
  );
}

export function createFriendAwardArt(
  doc: Document,
  source: FriendAwardArtSource,
  variant: FriendAwardArtVariant,
  base = '',
): HTMLElement | null {
  const art = friendAwardArt(source, base);
  if (!art) return null;
  const frame = doc.createElement('span');
  frame.className = artClass(variant, art);
  frame.dataset.faArt = art.generated ? 'image' : 'pending';
  frame.setAttribute('aria-hidden', 'true');
  const img = doc.createElement('img');
  img.className = 'fa-art__img';
  img.src = art.src;
  img.alt = '';
  img.decoding = 'async';
  img.draggable = false;
  frame.append(img);
  return frame;
}
