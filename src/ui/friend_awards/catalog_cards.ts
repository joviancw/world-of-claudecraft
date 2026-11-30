// Catalog card + detail payload builders shared by the Browse, Available and
// My creations tabs.

import type { CustomAwardCatalogEntry, CustomAwardTemplateView } from '../../world_api/deeds';
import { catalogVisibilityLabelKey } from '../custom_award_catalog_visibility';
import { customAwardSlotsLabel } from '../custom_award_slots_label';
import { esc } from '../esc';
import { friendAwardArtHtml } from '../friend_award_art';
import type { FriendAwardCatalogDetail } from '../friend_award_detail_dialog';
import { t } from '../i18n';
import { isFriendAwardSoundPickPending } from '../custom_award_sound_pick_status';
import {
  catalogSoundBadgeHtml,
  isCatalogSoundPending,
  templateSoundBadgeHtml,
} from './catalog_sound_state_core';

export function catalogDetailFromEntry(entry: CustomAwardCatalogEntry): FriendAwardCatalogDetail {
  return {
    kind: 'catalog',
    id: entry.id,
    title: entry.title,
    description: entry.description,
    authorName: entry.authorName,
    maxGrants: entry.maxGrants,
    grantsUsed: entry.grantsUsed,
    exhausted: entry.exhausted,
    ...(entry.recipients ? { recipients: entry.recipients } : {}),
    ...(entry.alertSoundUrl ? { alertSoundUrl: entry.alertSoundUrl } : {}),
    ...(entry.imageUrl ? { imageUrl: entry.imageUrl } : {}),
    ...(entry.imagePending ? { imagePending: true } : {}),
  };
}

export function templateDetail(
  row: CustomAwardTemplateView,
  giverName: string,
): FriendAwardCatalogDetail {
  return {
    kind: 'catalog',
    id: row.id,
    title: row.title,
    description: row.description,
    authorName: giverName,
    maxGrants: row.maxGrants,
    grantsUsed: row.grantsUsed,
    exhausted: row.exhausted,
    ...(row.alertSoundUrl ? { alertSoundUrl: row.alertSoundUrl } : {}),
    ...(row.imageUrl ? { imageUrl: row.imageUrl } : {}),
    ...(row.imagePending ? { imagePending: true } : {}),
  };
}

export function catalogCardHtml(entry: CustomAwardCatalogEntry): string {
  return (
    `<article class="fa-catalog-card fa-catalog-card--clickable" data-catalog-id="${entry.id}" role="button" tabindex="0" ` +
    `aria-label="${esc(t('friendAwards.detailOpen', { title: entry.title }))}">` +
    friendAwardArtHtml(entry, 'card') +
    `<h3 class="fa-catalog-title">${esc(entry.title)}</h3>` +
    (entry.description ? `<p class="fa-catalog-desc">${esc(entry.description)}</p>` : '') +
    `<p class="fa-catalog-meta">${esc(t('friendAwards.catalogAuthor', { name: entry.authorName }))}</p>` +
    `<p class="fa-catalog-slots">${esc(customAwardSlotsLabel(entry))}</p>` +
    (isCatalogSoundPending(entry) ? catalogSoundBadgeHtml('pending') : '') +
    (entry.recipients && entry.recipients.length > 0
      ? `<p class="fa-catalog-meta">${esc(
          t('friendAwards.catalogEarnedBy', { names: entry.recipients.join(', ') }),
        )}</p>`
      : '') +
    `</article>`
  );
}

export function templateCardHtml(row: CustomAwardTemplateView): string {
  return (
    `<article class="fa-catalog-card fa-catalog-card--clickable" data-template-id="${row.id}" role="button" tabindex="0" ` +
    `aria-label="${esc(t('friendAwards.detailOpen', { title: row.title }))}">` +
    friendAwardArtHtml(row, 'card') +
    `<h3 class="fa-catalog-title">${esc(row.title)}</h3>` +
    (row.description ? `<p class="fa-catalog-desc">${esc(row.description)}</p>` : '') +
    `<p class="fa-catalog-slots">${esc(customAwardSlotsLabel(row))}</p>` +
    `<p class="fa-catalog-meta">${esc(
      t('friendAwards.catalogVisibilityLine', {
        visibility: t(catalogVisibilityLabelKey(row.defaultVisibility)),
      }),
    )}</p>` +
    `</article>`
  );
}

/** My creations list card: action buttons are part of the HTML so the shell website always paints them. */
export function templateAuthoredListCardHtml(
  row: CustomAwardTemplateView,
  opts: { confirmingDelete?: boolean } = {},
): string {
  const confirming = opts.confirmingDelete === true;
  const deleteKey = confirming
    ? 'hudChrome.customAward.templatesConfirmDelete'
    : 'hudChrome.customAward.templatesDelete';
  const deleteAriaKey = confirming
    ? 'hudChrome.customAward.templatesConfirmDeleteAria'
    : 'hudChrome.customAward.templatesDeleteAria';
  const locked = row.grantsUsed > 0;
  const deleteTitle = locked ? t('hudChrome.customAward.templatesDeleteLocked') : '';
  const soundPending = isFriendAwardSoundPickPending(row.alertSoundStatus);
  return (
    `<article class="fa-catalog-card fa-catalog-card--clickable" data-template-id="${row.id}" role="button" tabindex="0" ` +
    `aria-label="${esc(t('friendAwards.detailOpen', { title: row.title }))}">` +
    friendAwardArtHtml(row, 'card') +
    `<h3 class="fa-catalog-title">${esc(row.title)}</h3>` +
    (row.description ? `<p class="fa-catalog-desc">${esc(row.description)}</p>` : '') +
    `<p class="fa-catalog-slots">${esc(customAwardSlotsLabel(row))}</p>` +
    `<p class="fa-catalog-meta">${esc(
      t('friendAwards.catalogVisibilityLine', {
        visibility: t(catalogVisibilityLabelKey(row.defaultVisibility)),
      }),
    )}</p>` +
    templateSoundBadgeHtml(row) +
    `<div class="fa-authored-actions">` +
    `<button type="button" class="btn btn-primary" data-fa-action="issue" data-friend-award-sound-control="1"` +
    `${soundPending ? ' disabled aria-busy="true"' : ''}>` +
    `${esc(t('hudChrome.customAward.templatesIssue'))}</button>` +
    `<button type="button" class="btn btn-danger" data-fa-action="delete" data-fa-template-delete="1"` +
    `${locked ? ' disabled' : ''}` +
    `${deleteTitle ? ` title="${esc(deleteTitle)}"` : ''}` +
    ` aria-label="${esc(t(deleteAriaKey, { title: row.title }))}">` +
    `${esc(t(deleteKey))}</button>` +
    `<button type="button" class="btn btn-secondary" data-fa-action="edit">` +
    `${esc(t('hudChrome.customAward.templatesEdit'))}</button>` +
    `</div></article>`
  );
}
