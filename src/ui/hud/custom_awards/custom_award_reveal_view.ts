// Pure contract for the custom-award reveal overlay (player-awarded achievements):
// timings, the payload shape, and the dedupe key. The DOM painting lives in
// custom_award_reveal_dom.ts.

export const CUSTOM_AWARD_REVEAL_MS = 6200;
export const CUSTOM_AWARD_REVEAL_GAP_MS = 250;
export const CUSTOM_AWARD_REVEAL_DEDUPE_MS = 6000;

export interface CustomAwardRevealPayload {
  recipient: string;
  title: string;
  giver: string;
  description?: string;
  recipientAccountId?: number;
  recipientPortraitUpdatedAt?: number | null;
  isRecipient: boolean;
  motion: boolean;
  playSound: boolean;
  dedupeKey: string;
  alertSoundUrl?: string;
  /** Generated award art; with a portrait the chip overlaps its corner. */
  imageUrl?: string;
  /** Art still generating: the crest stands in, in the same layout. */
  imagePending?: boolean;
}

export function customAwardRevealDedupeKey(parts: {
  recipient: string;
  title: string;
  giver: string;
}): string {
  return `${parts.recipient}\0${parts.title}\0${parts.giver}`;
}
