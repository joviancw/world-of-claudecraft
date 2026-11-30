// @vitest-environment jsdom
//
// The Friend Awards hub (src/ui/friend_awards/): one controller driven by a host,
// so the website and the in-game Book of Deeds share every tab. These tests run
// the real hub over stub hosts: tab switching, each tab's paint, the guest
// sign-in line, issue -> onIssued, and the in-game host's world adapter.

import { describe, expect, it, vi } from 'vitest';
import {
  FRIEND_AWARDS_TABS,
  FriendAwardsHub,
  type FriendAwardsHubHost,
  friendAwardsShellHtml,
  gameFriendAwardsHost,
  gameHasFriendAwards,
} from '../src/ui/friend_awards';
import type { IWorld } from '../src/world_api';
import type {
  CustomAwardCatalogEntry,
  CustomAwardInboxRow,
  CustomAwardsSource,
  CustomAwardTemplatesSource,
  CustomAwardTemplateView,
  UserSoundsSource,
} from '../src/world_api/deeds';

const flush = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
};

const entry = (id: number, title: string, extra: Partial<CustomAwardCatalogEntry> = {}) =>
  ({
    id,
    title,
    description: `${title} desc`,
    authorName: 'Giver',
    maxGrants: null,
    grantsUsed: 0,
    exhausted: false,
    ...extra,
  }) as CustomAwardCatalogEntry;

const template = (id: number, title: string): CustomAwardTemplateView =>
  ({
    id,
    title,
    description: 'd',
    isPublic: false,
    defaultVisibility: 'secret',
    maxGrants: null,
    grantsUsed: 0,
    exhausted: false,
  }) as unknown as CustomAwardTemplateView;

function stubSources() {
  const issued: Array<[number, string]> = [];
  const issuedMany: Array<[number, readonly string[]]> = [];
  const templates: CustomAwardTemplatesSource = {
    list: async () => [template(7, 'Brave')],
    create: async () => 'ok',
    patch: async () => 'ok',
    delete: async () => 'ok',
    issue: async (id: number, name: string) => {
      issued.push([id, name]);
      return { outcome: 'ok' };
    },
    issueMany: async (id: number, names: readonly string[]) => {
      issuedMany.push([id, names]);
      return {
        issued: names.map((recipientName) => ({ recipientName })),
        failed: [],
      };
    },
    listRecipientNames: async () => ['Mira', 'Pax'],
    catalog: async () => [entry(1, 'Hero', { recipients: ['Mira'] }), entry(2, 'Sage')],
  } as unknown as CustomAwardTemplatesSource;
  const awards = {
    list: async () => [{ title: 'Hero' }],
    listGiven: async () => [],
    inbox: async () => [
      {
        id: 4,
        title: 'Hero',
        description: 'x',
        recipientName: 'Mira',
        giverName: 'Giver',
        createdAt: 1,
      } as CustomAwardInboxRow,
    ],
  } as unknown as CustomAwardsSource;
  return { templates, awards, issued, issuedMany };
}

function mount(hostOver: Partial<FriendAwardsHubHost> = {}) {
  const { templates, awards, issued, issuedMany } = stubSources();
  const onIssued = vi.fn();
  const host: FriendAwardsHubHost = {
    soundBase: '',
    signedIn: () => true,
    session: async () => ({ templates, awards, giverName: 'Giver' }),
    catalog: () => templates.catalog(),
    onIssued,
    ...hostOver,
  };
  const root = document.createElement('div');
  root.innerHTML = friendAwardsShellHtml();
  document.body.append(root);
  const hub = new FriendAwardsHub(root, host);
  const panel = (tab: string) => root.querySelector<HTMLElement>(`[data-fa-panel="${tab}"]`)!;
  return { root, hub, panel, onIssued, issued, issuedMany };
}

describe('friend awards hub shell', () => {
  it('generates every in-game tab and panel with the shared hooks', () => {
    const root = document.createElement('div');
    root.innerHTML = friendAwardsShellHtml();
    const shown = FRIEND_AWARDS_TABS.filter((tab) => tab !== 'sounds');
    for (const tab of shown) {
      expect(root.querySelector(`[data-fa-tab="${tab}"]`)).not.toBeNull();
      expect(root.querySelector(`[data-fa-panel="${tab}"]`)).not.toBeNull();
    }
    expect(root.querySelector('[data-fa-tab="sounds"]')).toBeNull();
    expect(root.querySelectorAll('[hidden]').length).toBe(shown.length - 1);
  });

  it('adds the My sounds tab only for hosts that carry the clip source', () => {
    const root = document.createElement('div');
    root.innerHTML = friendAwardsShellHtml({ sounds: true });
    for (const tab of FRIEND_AWARDS_TABS) {
      expect(root.querySelector(`[data-fa-tab="${tab}"]`)).not.toBeNull();
      expect(root.querySelector(`[data-fa-panel="${tab}"]`)).not.toBeNull();
    }
  });
});

describe('friend awards live lists', () => {
  const row = (id: number, title: string) =>
    ({
      id,
      title,
      description: 'x',
      recipientName: 'Mira',
      giverName: 'Giver',
      createdAt: id,
    }) as CustomAwardInboxRow;

  function mountInbox(batches: Array<CustomAwardInboxRow[] | null>) {
    const { templates } = stubSources();
    let reads = 0;
    const awards = {
      list: async () => [],
      listGiven: async () => [],
      inbox: async () => {
        const next = batches[Math.min(reads++, batches.length - 1)];
        return next === undefined ? [] : next;
      },
    } as unknown as CustomAwardsSource;
    const ctx = mount({ session: async () => ({ templates, awards, giverName: 'Giver' }) });
    return { ...ctx, reads: () => reads };
  }

  it('shows an award another player gave while the Earned tab stays open', async () => {
    vi.useFakeTimers();
    const { hub, panel, reads } = mountInbox([[row(1, 'Hero')], [row(1, 'Hero'), row(2, 'Sage')]]);
    hub.show('earned');
    await vi.advanceTimersByTimeAsync(10);
    expect(panel('earned').querySelectorAll('[data-earned-id]').length).toBe(1);
    await vi.advanceTimersByTimeAsync(16_000);
    expect(reads()).toBe(2);
    expect(panel('earned').querySelectorAll('[data-earned-id]').length).toBe(2);
    hub.dispose();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(reads()).toBe(2);
    vi.useRealTimers();
  });

  it('recovers from a failed first read without a tab switch', async () => {
    vi.useFakeTimers();
    const { hub, panel } = mountInbox([null, [row(1, 'Hero')]]);
    hub.show('earned');
    await vi.advanceTimersByTimeAsync(10);
    expect(panel('earned').querySelector('.fa-error')).not.toBeNull();
    await vi.advanceTimersByTimeAsync(16_000);
    expect(panel('earned').querySelectorAll('[data-earned-id]').length).toBe(1);
    hub.dispose();
    vi.useRealTimers();
  });

  it('does not read while the Earned tab is hidden', async () => {
    vi.useFakeTimers();
    const { hub, panel, reads } = mountInbox([[row(1, 'Hero')]]);
    hub.show('earned');
    await vi.advanceTimersByTimeAsync(10);
    panel('earned').hidden = true;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(reads()).toBe(1);
    hub.dispose();
    vi.useRealTimers();
  });
});

describe('friend awards hub tabs', () => {
  it('shows one panel at a time and marks the active tab', () => {
    const { hub, panel, root } = mount();
    hub.show('earned');
    expect(panel('earned').hidden).toBe(false);
    expect(panel('browse').hidden).toBe(true);
    expect(root.querySelector('[data-fa-tab="earned"]')?.getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(root.querySelector('[data-fa-tab="browse"]')?.getAttribute('aria-selected')).toBe(
      'false',
    );
    hub.dispose();
  });

  it('switches tabs from clicks on the tab buttons', () => {
    const { hub, root } = mount();
    root.querySelector<HTMLElement>('[data-fa-tab="given"]')?.click();
    expect(hub.tab).toBe('given');
    hub.dispose();
  });

  it('browse paints catalog cards with who has earned each', async () => {
    const { hub, panel } = mount();
    hub.show('browse');
    await flush();
    expect(panel('browse').querySelectorAll('.fa-catalog-card').length).toBe(2);
    expect(panel('browse').textContent).toContain('Mira');
    hub.dispose();
  });

  it('available hides awards the account already earned', async () => {
    const { hub, panel } = mount();
    hub.show('available');
    await flush();
    const text = panel('available').textContent ?? '';
    expect(text).toContain('Sage');
    expect(text).not.toContain('Hero desc');
    hub.dispose();
  });

  it('earned lists the account inbox and opens each in a detail dialog', async () => {
    const { hub, panel } = mount();
    hub.show('earned');
    await flush();
    const rows = panel('earned').querySelectorAll<HTMLElement>('[data-earned-id]');
    expect(rows.length).toBe(1);
    rows[0].click();
    expect(document.querySelector('.friend-award-detail-backdrop')).not.toBeNull();
    hub.dispose();
  });

  it('repainting earned does not stack duplicate click handlers', async () => {
    const { hub, panel } = mount();
    hub.show('earned');
    await flush();
    hub.show('earned');
    await flush();
    for (const n of document.querySelectorAll('.friend-award-detail-backdrop')) n.remove();
    panel('earned').querySelector<HTMLElement>('[data-earned-id]')?.click();
    expect(document.querySelectorAll('.friend-award-detail-backdrop').length).toBe(1);
    hub.dispose();
  });

  it('guests see the sign-in line on every personal tab', async () => {
    const { hub, panel } = mount({ signedIn: () => false, session: async () => null });
    for (const tab of ['authored', 'earned', 'given'] as const) {
      hub.show(tab);
      await flush();
      expect(panel(tab).querySelector('.fa-empty')).not.toBeNull();
    }
    hub.dispose();
  });

  it('website shell mount finds tabs under .fa-panel like index.html', async () => {
    const { templates, awards } = stubSources();
    const host: FriendAwardsHubHost = {
      soundBase: '',
      signedIn: () => true,
      session: async () => ({ templates, awards, giverName: 'Giver' }),
      catalog: () => templates.catalog(),
      onIssued: () => {},
    };
    const section = document.createElement('section');
    section.id = 'friend-awards-view';
    section.innerHTML =
      '<div class="parchment-panel fa-panel">' +
      '<motion class="fa-hub-tabs"><button type="button" data-fa-tab="authored"></button></div>' +
      '<div data-fa-panel="authored"></div></div>';
    // fix typo motion -> div
    section.innerHTML =
      '<div class="parchment-panel fa-panel">' +
      '<div class="fa-hub-tabs"><button type="button" data-fa-tab="authored"></button></div>' +
      '<div data-fa-panel="authored"></div></div>';
    document.body.append(section);
    const hub = new FriendAwardsHub(
      section.querySelector('.fa-panel') as HTMLElement,
      host,
    );
    hub.show('authored');
    await flush();
    expect(section.querySelector('[data-fa-action="delete"]')).not.toBeNull();
    hub.dispose();
    section.remove();
  });

  it('my creations lists templates and issues through the host', async () => {
    const { hub, panel, onIssued, issuedMany } = mount();
    hub.show('authored');
    await flush();
    const card = panel('authored').querySelector('[data-template-id="7"]');
    expect(card).not.toBeNull();
    expect(card?.querySelector('[data-fa-action="delete"]')).not.toBeNull();
    const buttons = [...(card?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
    buttons[0].click();
    await flush();
    const checks = card?.querySelectorAll<HTMLInputElement>(
      '.fa-issue-panel input[type=checkbox]',
    );
    expect(checks?.length).toBeGreaterThan(0);
    checks![0].checked = true;
    checks![1].checked = true;
    const send = card?.querySelectorAll<HTMLButtonElement>('.fa-issue-panel button');
    send?.[send.length - 1].click();
    await flush();
    expect(issuedMany).toEqual([[7, ['Mira', 'Pax']]]);
    expect(onIssued).toHaveBeenCalledTimes(1);
    expect(onIssued.mock.calls[0][0]).toMatchObject({
      recipientNames: ['Mira', 'Pax'],
      title: 'Brave',
    });
    hub.dispose();
  });

  it('keeps two mounted hubs independent', () => {
    const a = mount();
    const b = mount();
    a.hub.show('given');
    expect(a.hub.tab).toBe('given');
    expect(b.hub.tab).toBe('browse');
    a.hub.dispose();
    b.hub.dispose();
  });
});

describe('in-game host', () => {
  const world = (over: Partial<IWorld>): IWorld =>
    ({
      player: { name: 'Hero' },
      customAwards: null,
      customAwardTemplates: null,
      ...over,
    }) as IWorld;

  it('is unavailable on the offline world', () => {
    expect(gameHasFriendAwards(world({}))).toBe(false);
  });

  it('builds a session from the world facets and routes issues to the Hud', async () => {
    const { templates, awards } = stubSources();
    const onIssued = vi.fn();
    const w = world({ customAwards: awards, customAwardTemplates: templates });
    expect(gameHasFriendAwards(w)).toBe(true);
    const host = gameFriendAwardsHost({ world: () => w, onIssued });
    expect(host.signedIn()).toBe(true);
    expect((await host.session())?.giverName).toBe('Hero');
    expect((await host.catalog())?.length).toBe(2);
    host.onIssued({ recipientName: 'Mira', title: 'Brave', description: '', giverName: 'Hero' });
    expect(onIssued).toHaveBeenCalledWith('Brave', 'Mira', undefined, false);
  });

  it('carries the My sounds source the world exposes, read at paint time', () => {
    const sounds = {
      base: '',
      list: async () => [],
      upload: async () => ({ ok: false, reason: 'failed' }),
      remove: async () => true,
      rename: async () => null,
    } as UserSoundsSource;
    let w = world({});
    const host = gameFriendAwardsHost({ world: () => w, onIssued: vi.fn() });
    expect(host.userSounds).toBeUndefined();
    w = world({ userSounds: sounds });
    expect(host.userSounds).toBe(sounds);
  });

  it('reports signed out when the world has no award sources', async () => {
    const host = gameFriendAwardsHost({ world: () => world({}), onIssued: vi.fn() });
    expect(host.signedIn()).toBe(false);
    expect(await host.session()).toBeNull();
    expect(await host.catalog()).toBeNull();
  });
});
