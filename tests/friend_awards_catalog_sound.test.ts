// @vitest-environment jsdom
//
// Catalog cards while the realm is still picking an alert clip: the spinner shows,
// the poll swaps it for the ready note, and the card's detail gets the fresh clip
// url so opening it plays without a refresh.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FriendAwardsHubHost } from '../src/ui/friend_awards';
import { catalogCardHtml, catalogDetailFromEntry } from '../src/ui/friend_awards/catalog_cards';
import { watchCatalogSounds } from '../src/ui/friend_awards/catalog_sound_poll';
import {
  newlyReadyCatalogSoundIds,
  pendingCatalogSoundIds,
} from '../src/ui/friend_awards/catalog_sound_state_core';
import type { CustomAwardCatalogEntry } from '../src/world_api/deeds';

const entry = (id: number, extra: Partial<CustomAwardCatalogEntry> = {}): CustomAwardCatalogEntry =>
  ({
    id,
    title: `Award ${id}`,
    description: 'd',
    authorName: 'Giver',
    maxGrants: null,
    grantsUsed: 0,
    exhausted: false,
    createdAt: 1,
    ...extra,
  }) as CustomAwardCatalogEntry;

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('catalog sound state core', () => {
  it('finds pending entries and the ones that became playable', () => {
    const before = [
      entry(1, { alertSoundStatus: 'pending' }),
      entry(2, { alertSoundStatus: 'pending' }),
    ];
    const pending = pendingCatalogSoundIds(before);
    expect([...pending]).toEqual([1, 2]);
    const after = [
      entry(1, { alertSoundStatus: 'ready', alertSoundUrl: '/api/friend-awards/sounds/1-a.mp3' }),
      entry(2, { alertSoundStatus: 'failed' }),
    ];
    expect([...newlyReadyCatalogSoundIds(pending, after)]).toEqual([1]);
  });

  it('only a pending card carries the spinner badge', () => {
    expect(catalogCardHtml(entry(1, { alertSoundStatus: 'pending' }))).toContain('woc-spinner');
    expect(catalogCardHtml(entry(2, { alertSoundStatus: 'ready' }))).not.toContain('woc-spinner');
    expect(catalogCardHtml(entry(3))).not.toContain('data-fa-sound');
  });
});

describe('watchCatalogSounds', () => {
  const hostFor = (reads: Array<CustomAwardCatalogEntry[]>): FriendAwardsHubHost => {
    let i = 0;
    return {
      soundBase: '',
      signedIn: () => false,
      session: async () => null,
      catalog: async () => reads[Math.min(i++, reads.length - 1)],
      onIssued: () => {},
    };
  };

  it('swaps the spinner for the ready note and hands the card its clip url', async () => {
    vi.useFakeTimers();
    const pending = entry(1, { alertSoundStatus: 'pending' });
    const ready = entry(1, {
      alertSoundStatus: 'ready',
      alertSoundUrl: '/api/friend-awards/sounds/1-a.mp3',
    });
    const root = document.createElement('div');
    root.innerHTML = catalogCardHtml(pending);
    document.body.append(root);
    const details = new Map([[1, catalogDetailFromEntry(pending)]]);
    const host = hostFor([[pending], [ready]]);
    const stop = watchCatalogSounds(root, host, [pending], details);

    await vi.advanceTimersByTimeAsync(3000);
    expect(root.querySelector('[data-fa-sound="pending"]')).not.toBeNull();
    expect(details.get(1)?.alertSoundUrl).toBeUndefined();

    await vi.advanceTimersByTimeAsync(3000);
    expect(root.querySelector('[data-fa-sound="pending"]')).toBeNull();
    expect(root.querySelector('[data-fa-sound="ready"]')).not.toBeNull();
    expect(root.querySelector('.woc-spinner')).toBeNull();
    expect(details.get(1)?.alertSoundUrl).toBe('/api/friend-awards/sounds/1-a.mp3');
    stop();
  });

  it('drops the badge on a failed pick and stops polling', async () => {
    vi.useFakeTimers();
    const pending = entry(4, { alertSoundStatus: 'pending' });
    const root = document.createElement('div');
    root.innerHTML = catalogCardHtml(pending);
    document.body.append(root);
    const catalog = vi.fn(async () => [entry(4, { alertSoundStatus: 'failed' })]);
    const host = { ...hostFor([]), catalog } as FriendAwardsHubHost;
    watchCatalogSounds(root, host, [pending], new Map());
    await vi.advanceTimersByTimeAsync(3000);
    expect(root.querySelector('[data-fa-sound]')).toBeNull();
    await vi.advanceTimersByTimeAsync(9000);
    expect(catalog).toHaveBeenCalledTimes(1);
  });

  it('does nothing (no timer) when no card is picking, and stops on dispose', async () => {
    vi.useFakeTimers();
    const root = document.createElement('div');
    document.body.append(root);
    const catalog = vi.fn(async () => []);
    const host = { ...hostFor([]), catalog } as FriendAwardsHubHost;
    watchCatalogSounds(root, host, [entry(5)], new Map())();
    const pending = entry(6, { alertSoundStatus: 'pending' });
    const stop = watchCatalogSounds(root, host, [pending], new Map());
    stop();
    await vi.advanceTimersByTimeAsync(10000);
    expect(catalog).not.toHaveBeenCalled();
  });
});
