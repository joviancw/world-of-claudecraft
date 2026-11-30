// DOM painting for the custom-award reveal overlay (player-awarded achievements).

import { accountPortraitUrl } from '../../account_portrait_url';
import { FRIEND_AWARD_CREST_ART, friendAwardArt } from '../../friend_award_art';
import { type TranslationKey, t } from '../../i18n';
import type { CustomAwardRevealPayload } from './custom_award_reveal_view';

/** Book-style golden deed art (same family as friend-award promos). */
export const CUSTOM_AWARD_CREST_ART = FRIEND_AWARD_CREST_ART;

function revealPortraitChip(url: string, size: 'lg' | 'md' | 'sm'): HTMLElement {
  const chip = document.createElement('div');
  chip.className = `portrait-chip portrait-${size} custom-award-reveal__portrait-chip`;
  const portraitRing = document.createElement('span');
  portraitRing.className = 'portrait-ring';
  const portraitImg = document.createElement('img');
  portraitImg.className = 'portrait-img';
  portraitImg.src = url;
  portraitImg.alt = '';
  portraitImg.decoding = 'async';
  portraitImg.draggable = false;
  portraitRing.append(portraitImg);
  chip.append(portraitRing);
  return chip;
}

export function buildCustomAwardRevealRoot(doc: Document): HTMLElement {
  const root = doc.createElement('div');
  root.id = 'custom-award-reveal-root';
  root.className = 'custom-award-reveal';
  root.setAttribute('aria-hidden', 'true');
  return root;
}

export function paintCustomAwardRevealCard(
  root: HTMLElement,
  payload: CustomAwardRevealPayload,
  assetBase = '',
): void {
  const crestSize = payload.isRecipient ? 120 : 96;
  const description =
    payload.description && payload.description.trim().length > 0 ? payload.description.trim() : '';
  root.replaceChildren();
  root.classList.toggle('custom-award-reveal--recipient', payload.isRecipient);
  root.classList.toggle('custom-award-reveal--spectator', !payload.isRecipient);
  root.classList.toggle('custom-award-reveal--motion', payload.motion);

  const backdrop = document.createElement('div');
  backdrop.className = 'custom-award-reveal__backdrop';

  const card = document.createElement('div');
  card.className = 'custom-award-reveal__card';
  card.setAttribute('role', 'presentation');

  const glow = document.createElement('div');
  glow.className = 'custom-award-reveal__glow';
  glow.setAttribute('aria-hidden', 'true');

  const sparks = document.createElement('div');
  sparks.className = 'custom-award-reveal__sparks';
  sparks.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 8; i++) {
    const spark = document.createElement('span');
    spark.className = 'custom-award-reveal__spark';
    sparks.appendChild(spark);
  }

  const crestWrap = document.createElement('div');
  crestWrap.className = 'custom-award-reveal__crest-wrap';
  const ring = document.createElement('div');
  ring.className = 'custom-award-reveal__ring';
  ring.setAttribute('aria-hidden', 'true');
  const portraitAccountId = payload.recipientAccountId;
  const portraitUrl =
    portraitAccountId && portraitAccountId > 0
      ? accountPortraitUrl('', portraitAccountId, payload.recipientPortraitUpdatedAt ?? null)
      : null;
  const art = friendAwardArt(payload, assetBase);
  if (art) {
    // Award art is the hero; the recipient's portrait overlaps its bottom corner.
    crestWrap.classList.add('custom-award-reveal__crest-wrap--art');
    const frame = document.createElement('div');
    frame.className = `custom-award-reveal__art${art.generated ? '' : ' custom-award-reveal__art--pending'}`;
    const img = document.createElement('img');
    img.className = 'custom-award-reveal__art-img';
    img.src = art.src;
    img.alt = '';
    img.decoding = 'async';
    img.draggable = false;
    frame.append(img);
    crestWrap.append(ring, frame);
    if (portraitUrl) {
      const chip = revealPortraitChip(portraitUrl, payload.isRecipient ? 'md' : 'sm');
      chip.classList.add('custom-award-reveal__portrait-chip--overlap');
      crestWrap.append(chip);
    }
  } else if (portraitUrl) {
    crestWrap.classList.add('custom-award-reveal__crest-wrap--portrait');
    crestWrap.append(ring, revealPortraitChip(portraitUrl, payload.isRecipient ? 'lg' : 'md'));
  } else {
    const crest = document.createElement('img');
    crest.className = 'custom-award-reveal__crest';
    crest.src = CUSTOM_AWARD_CREST_ART;
    crest.alt = '';
    crest.width = crestSize;
    crest.height = crestSize;
    crest.decoding = 'async';
    crestWrap.append(ring, crest);
  }

  const eyebrowKey = payload.isRecipient
    ? ('hudChrome.customAward.revealEyebrow' as TranslationKey)
    : ('hudChrome.customAward.revealSpectatorEyebrow' as TranslationKey);
  const eyebrow = document.createElement('p');
  eyebrow.className = 'custom-award-reveal__eyebrow';
  eyebrow.textContent = t(eyebrowKey);

  const hero = document.createElement('p');
  hero.className = 'custom-award-reveal__hero';
  hero.textContent = payload.recipient;

  const title = document.createElement('h2');
  title.className = 'custom-award-reveal__title';
  title.textContent = payload.title;

  const giver = document.createElement('p');
  giver.className = 'custom-award-reveal__giver';
  giver.textContent = t('hudChrome.customAward.revealGiver', { name: payload.giver });

  if (payload.isRecipient) {
    const blurb = document.createElement('p');
    blurb.className = 'custom-award-reveal__recipient';
    blurb.textContent = t('hudChrome.customAward.revealSelfBlurb' as TranslationKey);
    card.append(glow, sparks, crestWrap, eyebrow, title, hero, blurb, giver);
  } else {
    card.append(glow, sparks, crestWrap, eyebrow, hero, title, giver);
  }
  if (description) {
    const desc = document.createElement('p');
    desc.className = 'custom-award-reveal__description';
    desc.textContent = description;
    card.appendChild(desc);
  }

  backdrop.appendChild(card);
  root.appendChild(backdrop);
}
