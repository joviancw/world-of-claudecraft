// How an earned custom award appears to others (Friend Awards).

export const CUSTOM_AWARD_VISIBILITYS = ['full', 'title_only', 'secret'] as const;
export type CustomAwardVisibility = (typeof CUSTOM_AWARD_VISIBILITYS)[number];

export function parseCustomAwardVisibility(raw: unknown): CustomAwardVisibility | null {
  const v = typeof raw === 'string' ? raw.trim() : '';
  return (CUSTOM_AWARD_VISIBILITYS as readonly string[]).includes(v)
    ? (v as CustomAwardVisibility)
    : null;
}

export function customAwardHiddenFromVisibility(visibility: CustomAwardVisibility): boolean {
  return visibility === 'secret';
}

export function customAwardVisibilityFromHidden(hidden: boolean): CustomAwardVisibility {
  return hidden ? 'secret' : 'full';
}

/** Public surfaces omit secret awards entirely. */
export function customAwardIsPublic(visibility: CustomAwardVisibility): boolean {
  return visibility !== 'secret';
}

/** Inspect/leaderboard show at most the title when title_only. */
export function customAwardShowsFullPublicDetail(visibility: CustomAwardVisibility): boolean {
  return visibility === 'full';
}