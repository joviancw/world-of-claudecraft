import { describe, expect, it } from 'vitest';
import { CUSTOM_AWARD_FEED_PAGE_SIZE } from '../src/sim/custom_award_feed_page';
import {
  CATCH_UP_MAX_SHOWN,
  drainFeedSince,
  FIRST_LOOK_WINDOW_MS,
  recentEnoughOnFirstLook,
} from '../src/ui/custom_award_catchup_core';

const rows = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ id: from + i }));

/** A feed that behaves like the server: oldest first, one page at a time. */
function feed(total: number, pageSize = CUSTOM_AWARD_FEED_PAGE_SIZE) {
  const calls: number[] = [];
  const fetchPage = async (since: number) => {
    calls.push(since);
    return rows(since + 1, total).slice(0, pageSize);
  };
  return { fetchPage, calls };
}

describe('drainFeedSince', () => {
  it('shows only the newest 3 and moves the cursor past everything', async () => {
    const { fetchPage } = feed(9);
    const out = await drainFeedSince(fetchPage, 0);
    expect(CATCH_UP_MAX_SHOWN).toBe(3);
    expect(out?.show.map((r) => r.id)).toEqual([7, 8, 9]);
    expect(out?.maxId).toBe(9);
  });

  it('reads past the first page so a long absence shows the real newest, not the oldest page', async () => {
    const total = CUSTOM_AWARD_FEED_PAGE_SIZE * 2 + 7;
    const { fetchPage, calls } = feed(total);
    const out = await drainFeedSince(fetchPage, 0);
    expect(out?.show.map((r) => r.id)).toEqual([total - 2, total - 1, total]);
    expect(out?.maxId).toBe(total);
    expect(calls).toEqual([0, CUSTOM_AWARD_FEED_PAGE_SIZE, CUSTOM_AWARD_FEED_PAGE_SIZE * 2]);
  });

  it('returns nothing and keeps the cursor when the feed is empty', async () => {
    const out = await drainFeedSince(async () => [], 12);
    expect(out).toEqual({ show: [], maxId: 12 });
  });

  it('a failed read advances nothing so the next poll retries', async () => {
    expect(await drainFeedSince(async () => null, 4)).toBeNull();
    let n = 0;
    const flaky = async (since: number) => {
      n++;
      return n === 1 ? rows(since + 1, since + CUSTOM_AWARD_FEED_PAGE_SIZE) : null;
    };
    expect(await drainFeedSince(flaky, 0)).toBeNull();
  });

  it('filters before capping but still advances over rows it skipped', async () => {
    const { fetchPage } = feed(10);
    const out = await drainFeedSince(fetchPage, 0, { accept: (r) => r.id % 2 === 0 });
    expect(out?.show.map((r) => r.id)).toEqual([6, 8, 10]);
    const none = await drainFeedSince(fetchPage, 0, { accept: () => false });
    expect(none).toEqual({ show: [], maxId: 10 });
  });

  it('never loops on a feed that does not advance', async () => {
    let calls = 0;
    const stuck = async () => {
      calls++;
      return rows(1, CUSTOM_AWARD_FEED_PAGE_SIZE);
    };
    const out = await drainFeedSince(stuck, 0);
    expect(out?.maxId).toBe(CUSTOM_AWARD_FEED_PAGE_SIZE);
    expect(calls).toBeLessThanOrEqual(2);
  });
});

describe('recentEnoughOnFirstLook', () => {
  it('only celebrates awards inside the first-look window', () => {
    const now = 10 * FIRST_LOOK_WINDOW_MS;
    expect(recentEnoughOnFirstLook(now - 1000, now)).toBe(true);
    expect(recentEnoughOnFirstLook(now - FIRST_LOOK_WINDOW_MS - 1, now)).toBe(false);
  });
});
