import { describe, expect, it } from 'vitest';
import { friendAwardsRowHtml, loadFriendAwardsInto } from '../src/ui/friend_awards_board';
import { setLanguage, t } from '../src/ui/i18n';
import type { FriendAwardsHallEntry } from '../src/world_api/friend_awards_hall';

setLanguage('en');

function entry(over: Partial<FriendAwardsHallEntry> = {}): FriendAwardsHallEntry {
  return {
    accountId: 1,
    displayName: 'Balgath',
    awardCount: 1,
    awards: [
      {
        id: 10,
        title: 'MVP',
        description: 'Great run',
        giverName: 'Anna',
        recipientName: 'Balgath',
        createdAt: 1_700_000_000_000,
      },
    ],
    ...over,
  };
}

function host(): HTMLElement {
  let html = '';
  return {
    get innerHTML() {
      return html;
    },
    set innerHTML(v: string) {
      html = v;
    },
    addEventListener: () => {},
    contains: () => true,
  } as unknown as HTMLElement;
}

describe('friend_awards_board', () => {
  it('renders rank, account name, count, and awards', () => {
    const html = friendAwardsRowHtml(1, entry());
    expect(html).toContain('fa-rank');
    expect(html).toContain('Balgath');
    expect(html).toContain('fa-award-chip');
    expect(html).toContain('data-fa-award-id="10"');
    expect(html).toContain('MVP');
    expect(html).toContain('Anna');
    expect(html).toContain(`data-label="${t('friendAwards.countCol')}"`);
  });

  it('prefixes character names when an account has multiple recipients', () => {
    const html = friendAwardsRowHtml(
      2,
      entry({
        displayName: 'Alt, Main',
        awardCount: 2,
        awards: [
          { id: 1, title: 'A', description: '', giverName: 'G1', recipientName: 'Main', createdAt: 1 },
          { id: 2, title: 'B', description: '', giverName: 'G2', recipientName: 'Alt', createdAt: 2 },
        ],
      }),
    );
    expect(html).toContain('Main: A (G1)');
    expect(html).toContain('Alt: B (G2)');
  });

  it('loads the hall and paints rows', async () => {
    const el = host();
    await loadFriendAwardsInto(el, async () => ({
      enabled: true,
      entries: [entry(), entry({ accountId: 2, displayName: 'Cy', awardCount: 3 })],
    }));
    expect(el.innerHTML).toContain('fa-row');
    expect(el.innerHTML).toContain('Cy');
  });
});