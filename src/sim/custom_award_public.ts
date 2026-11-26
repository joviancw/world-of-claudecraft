import {
  type CustomAwardVisibility,
  customAwardShowsFullPublicDetail,
  parseCustomAwardVisibility,
} from './custom_award_visibility';

export interface CustomAwardPublicText {
  title: string;
  description: string;
  giverName: string;
  visibility: CustomAwardVisibility;
}

/** Public list rows: title_only strips description and giver. */
export function projectCustomAwardPublicText(row: CustomAwardPublicText): CustomAwardPublicText {
  if (customAwardShowsFullPublicDetail(row.visibility)) return row;
  return { ...row, description: '', giverName: '' };
}

export function visibilityFromDbRow(hidden: boolean, raw: unknown): CustomAwardVisibility {
  return parseCustomAwardVisibility(raw) ?? (hidden ? 'secret' : 'full');
}