// The pure model behind the Book of Deeds "Awarded by Friends" section (the
// private realm's player-awarded achievements, IWorldDeeds.customAwards).
// DOM-free so a Vitest drives it directly; custom_awards_section.ts paints it.

import { customTitleId } from '../sim/custom_titles';
import {
  customAwardHiddenFromVisibility,
  type CustomAwardVisibility,
} from '../sim/custom_award_visibility';
import type { CustomAwardView } from '../world_api/deeds';

export interface CustomAwardRowModel {
  id: number;
  title: string;
  description: string;
  giverName: string;
  createdAt: number;
  hidden: boolean;
  visibility: CustomAwardVisibility;
  // The first Reject press arms this row; only a second press rejects.
  confirmingReject: boolean;
  // This award is the worn title (src/sim/custom_titles.ts id).
  worn: boolean;
}

export type CustomAwardsSectionModel =
  | { state: 'absent' }
  | { state: 'empty' }
  | { state: 'rows'; rows: CustomAwardRowModel[] };

/** null list = the host has no awards surface (offline, or not a private
 *  realm): the section is not shown at all. Shown awards come first, hidden
 *  ones after; newest first within each group. */
export function customAwardsSectionModel(
  list: readonly CustomAwardView[] | null,
  confirmingId: number | null,
  wornTitle: string | null = null,
): CustomAwardsSectionModel {
  if (list === null) return { state: 'absent' };
  if (list.length === 0) return { state: 'empty' };
  const rows = [...list]
    .sort(
      (a, b) =>
        Number(customAwardHiddenFromVisibility(a.visibility)) -
          Number(customAwardHiddenFromVisibility(b.visibility)) ||
        b.createdAt - a.createdAt ||
        b.id - a.id,
    )
    .map((a) => ({
      ...a,
      hidden: customAwardHiddenFromVisibility(a.visibility),
      confirmingReject: a.id === confirmingId,
      worn: a.visibility !== 'secret' && customTitleId(a.id) === wornTitle,
    }));
  return { state: 'rows', rows };
}

/** The local mirror after a confirmed server write. */
export function applyCustomAwardHidden(
  list: readonly CustomAwardView[],
  id: number,
  hidden: boolean,
): CustomAwardView[] {
  return list.map((a) =>
    a.id === id
      ? {
          ...a,
          hidden,
          visibility: hidden ? 'secret' : a.visibility === 'secret' ? 'full' : a.visibility,
        }
      : a,
  );
}

export function applyCustomAwardVisibility(
  list: readonly CustomAwardView[],
  id: number,
  visibility: CustomAwardVisibility,
): CustomAwardView[] {
  return list.map((a) =>
    a.id === id
      ? { ...a, visibility, hidden: customAwardHiddenFromVisibility(visibility) }
      : a,
  );
}

export function nextCustomAwardVisibility(
  visibility: CustomAwardVisibility,
): CustomAwardVisibility {
  if (visibility === 'full') return 'title_only';
  if (visibility === 'title_only') return 'secret';
  return 'full';
}

export function customAwardVisibilityLabelKey(
  visibility: CustomAwardVisibility,
): 'hudChrome.customAward.visibilityFull' | 'hudChrome.customAward.visibilityTitleOnly' | 'hudChrome.customAward.visibilitySecret' {
  if (visibility === 'title_only') return 'hudChrome.customAward.visibilityTitleOnly';
  if (visibility === 'secret') return 'hudChrome.customAward.visibilitySecret';
  return 'hudChrome.customAward.visibilityFull';
}

export function applyCustomAwardRejected(
  list: readonly CustomAwardView[],
  id: number,
): CustomAwardView[] {
  return list.filter((a) => a.id !== id);
}
