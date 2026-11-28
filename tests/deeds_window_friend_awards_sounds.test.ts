// @vitest-environment jsdom
//
// The in-game Book of Deeds "Friend Awards" rail tab carries the same My sounds tab as the
// website: it appears when the online world exposes the clip source (IWorld.userSounds),
// paints the player's clips, and renames through that source. Drives the real DeedsWindow
// over jsdom with stub deps, the deeds_window_focus.test.ts pattern.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { freshDeedStats } from '../src/sim/deeds';
import type { UserSoundView } from '../src/sim/friend_award_user_sound_rules';
import { DeedsWindow, type DeedsWindowDeps } from '../src/ui/deeds_window';
import type { UserSoundsSource } from '../src/world_api/deeds';

vi.mock('../src/ui/icons', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/ui/icons')>()),
  iconDataUrl: () => 'data:,',
}));

const flush = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};

const clip = (id: number, name: string): UserSoundView => ({
  id,
  name,
  seconds: 3,
  labelStatus: 'ready',
  labels: ['applause'],
  transcript: 'well done',
  audioUrl: `/api/friend-awards/user-sounds/${id}/audio`,
});

function sounds(calls: string[]): UserSoundsSource {
  let name = 'first take';
  return {
    base: '',
    list: async () => [clip(1, name)],
    upload: async () => ({ ok: true, sound: clip(2, 'x') }),
    remove: async () => true,
    rename: async (id, next) => {
      calls.push(`rename:${id}:${next}`);
      name = next;
      return next;
    },
  };
}

function makeWindow(userSounds: UserSoundsSource | null): HTMLElement {
  const el = document.createElement('div');
  el.id = 'deeds-window';
  document.body.appendChild(el);
  const stats = freshDeedStats();
  const deps: DeedsWindowDeps = {
    root: () => el,
    world: () =>
      ({
        deedsEarned: new Map(),
        accountDeeds: new Map(),
        deedStats: stats,
        renown: 0,
        activeTitle: null,
        deedsRarity: async () => null,
        deedsRecent: async () => null,
        entities: new Map(),
        playerId: 1,
        setActiveTitle: () => {},
        activeBorder: null,
        setActiveBorder: () => {},
        cfg: { playerClass: 'warrior' },
        player: { name: 'Hero' },
        customAwards: { list: async () => [] },
        customAwardTemplates: {
          catalog: async () => [],
          list: async () => [],
          listRecipientNames: async () => [],
        },
        userSounds,
      }) as never,
    closeOthers: () => {},
    hideTooltip: () => {},
    consumePeek: () => false,
    captureFocus: () => null,
    restoreFocus: () => {},
    onWatchChanged: () => {},
    itemIcon: () => '',
    moneyHtml: () => '',
    itemTooltip: () => '',
    attachTooltip: () => {},
  };
  new DeedsWindow(deps).open('friendAwards');
  return el;
}

beforeEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('in-game Friend Awards tab: My sounds', () => {
  it('offers the My sounds tab when the online world carries the clip source', async () => {
    const calls: string[] = [];
    const el = makeWindow(sounds(calls));
    await flush();
    const tab = el.querySelector<HTMLElement>('[data-fa-tab="sounds"]');
    expect(tab).not.toBeNull();
    tab?.click();
    await flush();
    const panel = el.querySelector<HTMLElement>('[data-fa-panel="sounds"]');
    expect(panel?.querySelectorAll('.fa-sound-row').length).toBe(1);
    expect(panel?.textContent).toContain('first take');
    // The transcript and the new rename control ride along in game too.
    expect(panel?.textContent).toContain('well done');
    expect(panel?.querySelector('[data-sound-rename="1"]')).not.toBeNull();
  });

  it('renames a clip in game through the world source', async () => {
    const calls: string[] = [];
    const el = makeWindow(sounds(calls));
    await flush();
    el.querySelector<HTMLElement>('[data-fa-tab="sounds"]')?.click();
    await flush();
    el.querySelector<HTMLElement>('[data-sound-rename="1"]')?.click();
    const input = el.querySelector<HTMLInputElement>('.fa-sound-rename-input');
    expect(input?.value).toBe('first take');
    if (input) input.value = 'second take';
    el.querySelector<HTMLElement>('[data-sound-rename-save="1"]')?.click();
    await flush();
    expect(calls).toEqual(['rename:1:second take']);
    expect(el.querySelector('.fa-sound-name')?.textContent).toBe('second take');
  });

  it('hides the tab when the world has no clip source (offline)', async () => {
    const el = makeWindow(null);
    await flush();
    expect(el.querySelector('[data-fa-tab="browse"]')).not.toBeNull();
    expect(el.querySelector('[data-fa-tab="sounds"]')).toBeNull();
  });
});
