// Homepage poll for newly earned friend awards while logged in on the shell.

import { fetchCustomAwardInbox } from '../net/custom_award_inbox_client';
import type { CustomAwardInboxRow } from '../world_api/deeds';
import { drainFeedSince, recentEnoughOnFirstLook } from './custom_award_catchup_core';
import {
  hasAccountInboxCursor,
  readAccountInboxCursor,
  writeAccountInboxCursor,
} from './custom_award_inbox_cursor';
import { customAwardInboxForOwnedCharacter } from './custom_award_inbox_recipient';
import { registerCustomAwardHomeInboxPoke } from './custom_award_notify_poke';
import { collapseCustomAwardCelebrationRows } from './custom_award_celebration_batch';
import { celebrateCustomAwardOnShell } from './custom_award_shell_reveal';

const POLL_MS = 8_000;

export interface CustomAwardHomeInboxDeps {
  username: () => string | null;
  token: () => string | null;
  base: () => string;
  shellActive: () => boolean;
  ownedCharacterIds: () => Promise<number[]>;
  onOpenMine: () => void;
}

function showInboxCelebration(
  row: CustomAwardInboxRow,
  ownedCharacterIds: readonly number[],
): void {
  const isRecipient = customAwardInboxForOwnedCharacter(row, ownedCharacterIds);
  celebrateCustomAwardOnShell(row, { isRecipient });
}

export function startCustomAwardHomeInbox(deps: CustomAwardHomeInboxDeps): () => void {
  let timer: number | null = null;
  let running = false;

  const tick = async () => {
    if (running) return;
    if (!deps.shellActive()) return;
    const user = deps.username();
    const token = deps.token();
    if (!user || !token) return;
    running = true;
    try {
      const ownedCharacterIds = await deps.ownedCharacterIds();
      const since = readAccountInboxCursor(user);
      // The newest few are celebrated; the rest are marked seen without a popup.
      const firstLook = !hasAccountInboxCursor(user);
      const now = Date.now();
      const drained = await drainFeedSince(
        (cursor) => fetchCustomAwardInbox(token, deps.base(), cursor),
        since,
        { accept: (row) => !firstLook || recentEnoughOnFirstLook(row.createdAt, now) },
      );
      if (!drained) return;
      if (drained.maxId === since && !firstLook) return;
      writeAccountInboxCursor(user, drained.maxId);
      const mine = drained.show.filter((row) =>
        customAwardInboxForOwnedCharacter(row, ownedCharacterIds),
      );
      const merged = collapseCustomAwardCelebrationRows(mine);
      for (const row of merged) showInboxCelebration(row, ownedCharacterIds);
    } finally {
      running = false;
    }
  };

  const start = () => {
    if (timer !== null) return;
    void tick();
    timer = window.setInterval(() => void tick(), POLL_MS);
  };

  const stop = () => {
    if (timer !== null) window.clearInterval(timer);
    timer = null;
  };

  const onVis = () => {
    if (document.visibilityState === 'visible' && deps.shellActive() && deps.token()) void tick();
  };
  document.addEventListener('visibilitychange', onVis);
  if (deps.shellActive() && deps.token()) start();
  registerCustomAwardHomeInboxPoke(() => void tick());

  return () => {
    registerCustomAwardHomeInboxPoke(() => {});
    stop();
    document.removeEventListener('visibilitychange', onVis);
  };
}
