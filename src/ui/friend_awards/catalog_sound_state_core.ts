// Pure view model for the alert-clip state of catalog cards: which entries are
// still picking, the badge markup, and which entries settled between two reads.

import type { CustomAwardCatalogEntry, CustomAwardTemplateView } from '../../world_api/deeds';
import { isFriendAwardSoundPickPending } from '../custom_award_sound_pick_status';
import { esc } from '../esc';
import { t } from '../i18n';

export type CatalogSoundBadge = 'pending' | 'ready';

export function isCatalogSoundPending(
  entry: Pick<CustomAwardCatalogEntry, 'alertSoundStatus'>,
): boolean {
  return entry.alertSoundStatus === 'pending';
}

export function pendingCatalogSoundIds(entries: readonly CustomAwardCatalogEntry[]): Set<number> {
  return new Set(entries.filter(isCatalogSoundPending).map((e) => e.id));
}

/** The badge line under a card: a spinner while picking, a plain note once playable. */
export function templateSoundBadgeHtml(row: Pick<CustomAwardTemplateView, 'alertSoundStatus'>): string {
  if (!isFriendAwardSoundPickPending(row.alertSoundStatus)) return '';
  return catalogSoundBadgeHtml('pending');
}

export function catalogSoundBadgeHtml(state: CatalogSoundBadge): string {
  if (state === 'pending') {
    return (
      `<p class="fa-catalog-sound" data-fa-sound="pending" role="status">` +
      `<span class="woc-spinner" aria-hidden="true"></span>${esc(t('friendAwards.soundPending'))}</p>`
    );
  }
  return `<p class="fa-catalog-sound" data-fa-sound="ready" role="status">${esc(t('friendAwards.soundReady'))}</p>`;
}

/** Ids that were pending and are now playable (ready with a clip url). */
export function newlyReadyCatalogSoundIds(
  wasPending: ReadonlySet<number>,
  next: readonly CustomAwardCatalogEntry[],
): Set<number> {
  return new Set(
    next
      .filter((e) => wasPending.has(e.id) && !isCatalogSoundPending(e) && Boolean(e.alertSoundUrl))
      .map((e) => e.id),
  );
}
