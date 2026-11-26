// Labels for the template catalog-visibility dropdown (see
// src/sim/custom_award_catalog_visibility.ts for the rule).

import type { CustomAwardVisibility } from '../sim/custom_award_visibility';

export type CatalogVisibilityLabelKey =
  | 'hudChrome.customAward.catalogVisibilityHidden'
  | 'hudChrome.customAward.catalogVisibilityTitleOnly'
  | 'hudChrome.customAward.catalogVisibilityFull';

export function catalogVisibilityLabelKey(
  visibility: CustomAwardVisibility,
): CatalogVisibilityLabelKey {
  if (visibility === 'secret') return 'hudChrome.customAward.catalogVisibilityHidden';
  if (visibility === 'title_only') return 'hudChrome.customAward.catalogVisibilityTitleOnly';
  return 'hudChrome.customAward.catalogVisibilityFull';
}
