// @vitest-environment happy-dom
//
// Generated friend-award art on the client: only the realm's own image path is
// accepted, the crest stands in while generating, awards without an image keep their
// existing look, and placed placeholders swap to the stored art in place.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseCustomAwardCatalogBody } from '../src/net/custom_award_catalog_client';
import { parseCustomAwardInboxBody } from '../src/net/custom_award_inbox_client';
import {
  FRIEND_AWARD_CREST_ART,
  friendAwardArt,
  friendAwardArtHtml,
} from '../src/ui/friend_award_art';
import { parseFriendAwardImageFields } from '../src/ui/friend_award_image_url';
import type { FriendAwardsHubHost } from '../src/ui/friend_awards';
import { pendingArtIds, swapFriendAwardArt } from '../src/ui/friend_awards/art_swap';
import { catalogCardHtml, catalogDetailFromEntry } from '../src/ui/friend_awards/catalog_cards';
import { watchCatalogSounds } from '../src/ui/friend_awards/catalog_sound_poll';
import {
  buildCustomAwardRevealRoot,
  paintCustomAwardRevealCard,
} from '../src/ui/hud/custom_awards/custom_award_reveal_dom';
import type { CustomAwardCatalogEntry } from '../src/world_api/deeds';

const IMG = '/api/friend-awards/images/12-0123456789abcdef.png';

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('friend award image fields', () => {
  it('accepts only the realm image path, never foreign or crafted URLs', () => {
    expect(parseFriendAwardImageFields({ imageUrl: IMG })).toEqual({ imageUrl: IMG });
    for (const bad of [
      'http://192.168.86.27:8765/api/v1/jobs/x/image',
      `https://evil.example${IMG}`,
      `//evil.example${IMG}`,
      '/api/friend-awards/images/../../admin.png',
      'javascript:alert(1)',
      '/api/friend-awards/images/12-0123456789abcdef.png?x=1',
      42,
    ]) {
      expect(parseFriendAwardImageFields({ imageUrl: bad })).toEqual({});
    }
    expect(parseFriendAwardImageFields({ imagePending: true })).toEqual({ imagePending: true });
    expect(parseFriendAwardImageFields({ imagePending: 'yes' })).toEqual({});
  });

  it('flows through the catalog and inbox parsers', () => {
    const catalog = parseCustomAwardCatalogBody({
      enabled: true,
      entries: [
        { id: 1, title: 'A', description: 'd', authorName: 'G', createdAt: 1, imageUrl: IMG },
        { id: 2, title: 'B', description: 'd', authorName: 'G', createdAt: 1, imagePending: true },
        { id: 3, title: 'C', description: 'd', authorName: 'G', createdAt: 1, imageUrl: 'http://evil/x.png' },
      ],
    });
    expect(catalog?.map((e) => [e.imageUrl, e.imagePending])).toEqual([
      [IMG, undefined],
      [undefined, true],
      [undefined, undefined],
    ]);
    const inbox = parseCustomAwardInboxBody({
      enabled: true,
      awards: [
        {
          id: 4,
          title: 'T',
          description: '',
          giverName: 'G',
          recipientName: 'R',
          recipientCharacterId: 1,
          createdAt: 1,
          imageUrl: IMG,
        },
      ],
    });
    expect(inbox?.[0]?.imageUrl).toBe(IMG);
  });
});

describe('friend award art', () => {
  it('uses the stored image, the crest while pending, and nothing otherwise', () => {
    expect(friendAwardArt({ imageUrl: IMG })).toEqual({ src: IMG, generated: true });
    expect(friendAwardArt({ imagePending: true })).toEqual({ src: FRIEND_AWARD_CREST_ART, generated: false });
    expect(friendAwardArt({})).toBeNull();
    expect(friendAwardArt({ imageUrl: 'http://evil/x.png' })).toBeNull();
    expect(friendAwardArt({ imageUrl: IMG }, 'https://play.example')?.src).toBe(`https://play.example${IMG}`);
  });

  it('renders per-surface markup and nothing for awards without art', () => {
    const card = friendAwardArtHtml({ imageUrl: IMG }, 'card');
    expect(card).toContain('fa-art fa-art--card"');
    expect(card).toContain('data-fa-art="image"');
    expect(card).toContain(`src="${IMG}"`);
    expect(friendAwardArtHtml({ imagePending: true }, 'row')).toContain('fa-art--row fa-art--pending');
    expect(friendAwardArtHtml({}, 'detail')).toBe('');
  });

  it('swaps a placed crest for the stored image, or drops it when generation failed', () => {
    const host = document.createElement('article');
    host.innerHTML = `${friendAwardArtHtml({ imagePending: true }, 'card')}<h3>Title</h3>`;
    swapFriendAwardArt(host, { imageUrl: IMG }, 'card');
    expect(host.querySelectorAll('[data-fa-art]').length).toBe(1);
    expect(host.querySelector('[data-fa-art]')?.getAttribute('data-fa-art')).toBe('image');
    expect(host.querySelector('img')?.getAttribute('src')).toBe(IMG);
    expect(host.firstElementChild?.matches('[data-fa-art]')).toBe(true);

    const failed = document.createElement('article');
    failed.innerHTML = `${friendAwardArtHtml({ imagePending: true }, 'card')}<h3>Title</h3>`;
    swapFriendAwardArt(failed, {}, 'card');
    expect(failed.querySelector('[data-fa-art]')).toBeNull();
    expect(failed.querySelector('h3')).not.toBeNull();

    expect([...pendingArtIds([{ id: 1, imagePending: true }, { id: 2, imageUrl: IMG }, { id: 3 }])]).toEqual([1]);
  });
});

describe('catalog art polling', () => {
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

  it('replaces the crest with the generated art and refreshes the detail, then stops', async () => {
    vi.useFakeTimers();
    const pending = entry(1, { imagePending: true });
    const ready = entry(1, { imageUrl: IMG });
    const root = document.createElement('div');
    root.innerHTML = catalogCardHtml(pending);
    document.body.append(root);
    expect(root.querySelector('[data-fa-art="pending"]')).not.toBeNull();
    const details = new Map([[1, catalogDetailFromEntry(pending)]]);
    const reads = [[pending], [ready]];
    let i = 0;
    const catalog = vi.fn(async () => reads[Math.min(i++, reads.length - 1)]);
    const host = {
      soundBase: '',
      signedIn: () => false,
      session: async () => null,
      catalog,
      onIssued: () => {},
    } as unknown as FriendAwardsHubHost;
    const stop = watchCatalogSounds(root, host, [pending], details);

    await vi.advanceTimersByTimeAsync(3000);
    expect(root.querySelector('[data-fa-art="pending"]')).not.toBeNull();
    await vi.advanceTimersByTimeAsync(3000);
    expect(root.querySelector('[data-fa-art="pending"]')).toBeNull();
    expect(root.querySelector('[data-fa-art="image"] img')?.getAttribute('src')).toBe(IMG);
    expect(details.get(1)?.imageUrl).toBe(IMG);
    await vi.advanceTimersByTimeAsync(12000);
    expect(catalog).toHaveBeenCalledTimes(2);
    stop();
  });
});

describe('reveal art', () => {
  const base = {
    recipient: 'Sir Jovi',
    title: 'Fish Whisperer',
    giver: 'Ann Example',
    isRecipient: true,
    motion: false,
    playSound: false,
    dedupeKey: 'k',
  };

  it('shows the generated image as the hero with the portrait chip overlapping it', () => {
    const root = buildCustomAwardRevealRoot(document);
    paintCustomAwardRevealCard(root, { ...base, imageUrl: IMG, recipientAccountId: 9 });
    const wrap = root.querySelector('.custom-award-reveal__crest-wrap');
    expect(wrap?.classList.contains('custom-award-reveal__crest-wrap--art')).toBe(true);
    expect(root.querySelector('.custom-award-reveal__art-img')?.getAttribute('src')).toBe(IMG);
    expect(root.querySelector('.custom-award-reveal__art--pending')).toBeNull();
    expect(root.querySelector('.custom-award-reveal__portrait-chip--overlap')).not.toBeNull();
    expect(root.querySelector('.custom-award-reveal__crest')).toBeNull();
  });

  it('uses the crest in the same layout while the art is generating', () => {
    const root = buildCustomAwardRevealRoot(document);
    paintCustomAwardRevealCard(root, { ...base, imagePending: true, recipientAccountId: 9 });
    expect(root.querySelector('.custom-award-reveal__art--pending img')?.getAttribute('src')).toBe(
      FRIEND_AWARD_CREST_ART,
    );
    expect(root.querySelector('.custom-award-reveal__portrait-chip--overlap')).not.toBeNull();
  });

  it('keeps the existing portrait and crest layouts for awards without an image', () => {
    const withPortrait = buildCustomAwardRevealRoot(document);
    paintCustomAwardRevealCard(withPortrait, { ...base, recipientAccountId: 9 });
    expect(withPortrait.querySelector('.custom-award-reveal__crest-wrap--portrait')).not.toBeNull();
    expect(withPortrait.querySelector('.custom-award-reveal__art')).toBeNull();

    const plain = buildCustomAwardRevealRoot(document);
    paintCustomAwardRevealCard(plain, { ...base, imageUrl: 'http://192.168.86.27:8765/x.png' });
    expect(plain.querySelector('.custom-award-reveal__crest')?.getAttribute('src')).toBe(FRIEND_AWARD_CREST_ART);
    expect(plain.querySelector('.custom-award-reveal__art')).toBeNull();
  });
});
