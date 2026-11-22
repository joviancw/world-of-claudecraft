// In-world poll for friend awards earned while offline (or missed chat fan-out).

import { fetchCustomAwardInbox } from '../net/custom_award_inbox_client';
import type { CustomAwardInboxRow } from '../world_api/deeds';
import {
  inboxCursorKeyForCharacter,
  readInboxCursor,
  writeInboxCursor,
} from './custom_award_inbox_cursor';

const POLL_MS = 45_000;

export interface CustomAwardGameInboxDeps {
  inWorld: () => boolean;
  token: () => string | null;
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
    const characterId = deps.characterId();
    if (!token || characterId === null) return;
    running = true;
    try {
      const key = inboxCursorKeyForCharacter(characterId);
      const since = readInboxCursor(key);
      const rows = await fetchCustomAwardInbox(token, deps.base(), since);
      if (!rows || rows.length === 0) return;
      const mine = filterInboxForCharacter(rows, characterId);
      let maxId = since;
      for (const row of rows) maxId = Math.max(maxId, row.id);
      writeInboxCursor(key, maxId);
      if (mine.length > 0) deps.onRows(mine);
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

  return () => {
    stop();
    document.removeEventListener('visibilitychange', onVis);
  };
}