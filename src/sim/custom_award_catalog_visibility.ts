// Catalog visibility of an award template: how the public achievements catalog
// shows it BEFORE anyone earns it. Reuses the visibility values: full, title_only,
// and secret (hidden: not listed). After the first grant the catalog shows
// everything, so this only governs the unearned state.

import type { CustomAwardVisibility } from './custom_award_visibility';

/**
 * The catalog visibility a stored template row means. The catalog flag wins:
 * an unlisted row is hidden, a listed row is title only or full (a listed row
 * can never be secret).
 */
export function catalogVisibilityFromRow(
  isPublic: boolean,
  storedVisibility: CustomAwardVisibility,
): CustomAwardVisibility {
  if (!isPublic) return 'secret';
  return storedVisibility === 'title_only' ? 'title_only' : 'full';
}

/** Catalog listing flag for a visibility pick (hidden templates are not listed). */
export function catalogVisibilityIsListed(visibility: CustomAwardVisibility): boolean {
  return visibility !== 'secret';
}

/** The catalog shows the description once the award is full, or once anyone earned it. */
export function catalogShowsDescription(
  visibility: CustomAwardVisibility,
  grantsUsed: number,
): boolean {
  return visibility === 'full' || grantsUsed > 0;
}
