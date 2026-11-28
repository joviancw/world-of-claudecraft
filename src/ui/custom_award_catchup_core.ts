// Catch-up rules for the friend-award pollers (account inbox, realm activity, in-game inbox).
// After a long absence there can be hundreds of awards waiting. The feeds page oldest-first, so
// celebrating what one page returns replays stale awards. This reads every pending page, then
// keeps only the newest few for display; the cursor still jumps past all of them.
// Pure and DOM-free so a test imports it.

import { CUSTOM_AWARD_FEED_PAGE_SIZE } from '../sim/custom_award_feed_page';

/** Awards celebrated after being away; anything older is marked seen without a popup. */
export const CATCH_UP_MAX_SHOWN = 3;
const MAX_PAGES = 40;
/** A browser with no stored cursor (new device, cleared storage) cannot tell "new" from "already
 *  celebrated", so it only celebrates awards from this window; older ones are marked seen. */
export const FIRST_LOOK_WINDOW_MS = 24 * 60 * 60 * 1000;

export function recentEnoughOnFirstLook(createdAtMs: number, nowMs: number): boolean {
  return nowMs - createdAtMs <= FIRST_LOOK_WINDOW_MS;
}

export interface DrainedFeed<T> {
  /** The newest rows to show, oldest first (at most `keep`, only rows `accept` allowed). */
  show: T[];
  /** Highest id seen across ALL rows, accepted or not: the next cursor. */
  maxId: number;
}

export async function drainFeedSince<T extends { id: number }>(
  fetchPage: (since: number) => Promise<readonly T[] | null>,
  since: number,
  opts: {
    keep?: number;
    pageSize?: number;
    maxPages?: number;
    accept?: (row: T) => boolean;
  } = {},
): Promise<DrainedFeed<T> | null> {
  const keep = opts.keep ?? CATCH_UP_MAX_SHOWN;
  const pageSize = opts.pageSize ?? CUSTOM_AWARD_FEED_PAGE_SIZE;
  const maxPages = opts.maxPages ?? MAX_PAGES;
  const accept = opts.accept ?? (() => true);
  let cursor = since;
  let show: T[] = [];
  for (let page = 0; page < maxPages; page++) {
    const rows = await fetchPage(cursor);
    // A failed read advances nothing, so the next poll retries from the same place.
    if (rows === null) return null;
    if (rows.length === 0) break;
    let pageMax = cursor;
    for (const row of rows) pageMax = Math.max(pageMax, row.id);
    if (pageMax <= cursor) break; // no progress: never loop on a misbehaving feed
    show = [...show, ...rows.filter(accept)].slice(-keep);
    cursor = pageMax;
    if (rows.length < pageSize) break;
  }
  return { show, maxId: cursor };
}
