// In-world poll for friend awards earned while offline (or missed chat fan-out).

import { fetchCustomAwardInbox } from '../net/custom_award_inbox_client';
import type { CustomAwardInboxRow } from '../world_api/deeds';
import { drainFeedSince, recentEnoughOnFirstLook } from './custom_award_catchup_core';
import {
  hasAccountInboxCursor,
  readAccountInboxCursor,
  writeAccountInboxCursor,
} from './custom_award_inbox_cursor';
import { registerCustomAwardGameInboxPoke } from './custom_award_notify_poke';

const POLL_MS = 45_000;

export interface CustomAwardGameInboxDeps {
  inWorld: () => boolean;
  token: () => string | null;
  username: () => string | null;
  base: () => string;
  characterId: () => number | null;
  onRows: (rows: readonly CustomAwardInboxRow[]) => void;
}

export function filterInboxForCharacter(
  rows: readonly CustomAwardInboxRow[],
  characterId: number,
): CustomAwardInboxRow[] {
  return rows.filter((row) => row.recipientCharacterId === characterId);
}

export function startCustomAwardGameInbox(deps: CustomAwardGameInboxDeps): () => void {
  let timer: number | null = null;
  let running = false;

  const tick = async () => {
    if (running) return;
    if (!deps.inWorld() || document.visibilityState === 'hidden') return;
    const token = deps.token();
    const username = deps.username();
    const characterId = deps.characterId();
    if (!token || !username || characterId === null) return;
    running = true;
    try {
      const since = readAccountInboxCursor(username, characterId);
      // Only this character's newest few are celebrated; everything up to the newest id
      // is marked seen, so a long absence never replays a backlog.
      const firstLook = !hasAccountInboxCursor(username, characterId);
      const now = Date.now();
      const drained = await drainFeedSince(
        (cursor) => fetchCustomAwardInbox(token, deps.base(), cursor),
        since,
        {
          accept: (row) =>
            row.recipientCharacterId === characterId &&
            (!firstLook || recentEnoughOnFirstLook(row.createdAt, now)),
        },
      );
      if (!drained) return;
      if (drained.maxId === since && !firstLook) return;
      writeAccountInboxCursor(username, drained.maxId, characterId);
      if (drained.show.length > 0) deps.onRows(drained.show);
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
    if (document.visibilityState === 'visible' && deps.inWorld() && deps.token()) void tick();
  };
  document.addEventListener('visibilitychange', onVis);
  if (deps.inWorld() && deps.token()) start();
  registerCustomAwardGameInboxPoke(() => void tick());

  return () => {
    registerCustomAwardGameInboxPoke(() => {});
    stop();
    document.removeEventListener('visibilitychange', onVis);
  };
}
