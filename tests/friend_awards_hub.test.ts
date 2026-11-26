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
  const templates: CustomAwardTemplatesSource = {
    list: async () => [template(7, 'Brave')],
    create: async () => 'ok',
    patch: async () => 'ok',
    delete: async () => true,
    issue: async (id: number, name: string) => {
      issued.push([id, name]);
      return { outcome: 'ok' };
    },
    listRecipientNames: async () => ['Mira'],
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
  return { templates, awards, issued };
}

function mount(hostOver: Partial<FriendAwardsHubHost> = {}) {
  const { templates, awards, issued } = stubSources();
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
  return { root, hub, panel, onIssued, issued };
}

describe('friend awards hub shell', () => {
  it('generates every tab and panel with the shared hooks', () => {
    const root = document.createElement('div');
    root.innerHTML = friendAwardsShellHtml();
    for (const tab of FRIEND_AWARDS_TABS) {
      expect(root.querySelector(`[data-fa-tab="${tab}"]`)).not.toBeNull();
      expect(root.querySelector(`[data-fa-panel="${tab}"]`)).not.toBeNull();
    }
    expect(root.querySelectorAll('[hidden]').length).toBe(FRIEND_AWARDS_TABS.length - 1);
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

  it('my creations lists templates and issues through the host', async () => {
    const { hub, panel, onIssued, issued } = mount();
    hub.show('authored');
    await flush();
    const card = panel('authored').querySelector('[data-template-id="7"]');
    expect(card).not.toBeNull();
    const buttons = [...(card?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
    buttons[0].click();
    await flush();
    const select = card?.querySelector<HTMLSelectElement>('.fa-issue-panel select');
    expect(select).not.toBeNull();
    select!.value = 'Mira';
    select!.dispatchEvent(new Event('change', { bubbles: true }));
    const send = card?.querySelectorAll<HTMLButtonElement>('.fa-issue-panel button');
    send?.[send.length - 1].click();
    await flush();
    expect(issued).toEqual([[7, 'Mira']]);
    expect(onIssued).toHaveBeenCalledTimes(1);
    expect(onIssued.mock.calls[0][0]).toMatchObject({ recipientName: 'Mira', title: 'Brave' });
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
    expect(onIssued).toHaveBeenCalledWith('Brave', 'Mira', undefined);
  });

  it('reports signed out when the world has no award sources', async () => {
    const host = gameFriendAwardsHost({ world: () => world({}), onIssued: vi.fn() });
    expect(host.signedIn()).toBe(false);
    expect(await host.session()).toBeNull();
    expect(await host.catalog()).toBeNull();
  });
});
