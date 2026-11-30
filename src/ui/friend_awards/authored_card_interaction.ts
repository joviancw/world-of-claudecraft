// My creations card chrome: when to open the detail dialog vs let Edit / Issue UI handle input.

export const AUTHORED_CARD_DETAIL_EXEMPT =
  'button, input, textarea, select, label, .fa-authored-edit, .fa-issue-panel';

/** True when the event target is an in-card control or open editor; do not open the detail sheet. */
export function authoredCardDetailBlockedTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(AUTHORED_CARD_DETAIL_EXEMPT) !== null;
}
