// Friend-award celebration on the homepage shell (same overlay as in-game).

import type { CustomAwardInboxRow } from '../world_api/deeds';
import { CustomAwardRevealPainter } from './hud/custom_awards/custom_award_reveal_painter';
import { customAwardRevealDedupeKey } from './hud/custom_awards/custom_award_reveal_view';

let painter: CustomAwardRevealPainter | null = null;

function shellRevealPainter(): CustomAwardRevealPainter {
  if (!painter) {
    painter = new CustomAwardRevealPainter({
      mountParent: () => document.body,
      reducedMotion: () =>
        window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
        document.body.classList.contains('reduce-motion'),
    });
  }
  return painter;
}

export function celebrateCustomAwardOnShell(
  row: Pick<CustomAwardInboxRow, 'recipientName' | 'title' | 'giverName' | 'description'>,
  opts: { isRecipient: boolean },
): void {
  const parts = { recipient: row.recipientName, title: row.title, giver: row.giverName };
  shellRevealPainter().enqueue({
    recipient: parts.recipient,
    title: parts.title,
    giver: parts.giver,
    description: row.description,
    isRecipient: opts.isRecipient,
    playSound: true,
    dedupeKey: customAwardRevealDedupeKey(parts),
  });
}

export function clearCustomAwardShellReveal(): void {
  painter?.clear();
}