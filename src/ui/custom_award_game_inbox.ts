// In-world poll for friend awards earned while offline (or missed chat fan-out).

import { fetchCustomAwardInbox } from '../net/custom_award_inbox_client';
import type { CustomAwardInboxRow } from '../world_api/deeds';
import { readAccountInboxCursor, writeAccountInboxCursor } from './custom_award_inbox_cursor';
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
      const rows = await fetchCustomAwardInbox(token, deps.base(), since);
      if (!rows || rows.length === 0) return;
      const mine = filterInboxForCharacter(rows, characterId);
      let maxId = since;
      for (const row of rows) maxId = Math.max(maxId, row.id);
      writeAccountInboxCursor(username, maxId, characterId);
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
  registerCustomAwardGameInboxPoke(() => void tick());

  return () => {
    registerCustomAwardGameInboxPoke(() => {});
    stop();
    document.removeEventListener('visibilitychange', onVis);
  };
}