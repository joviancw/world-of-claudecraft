// Homepage poll for newly earned friend awards while logged in on the shell.

import { fetchCustomAwardInbox } from '../net/custom_award_inbox_client';
import type { CustomAwardInboxRow } from '../world_api/deeds';
import {
  inboxCursorKeyForUsername,
  readInboxCursor,
  writeInboxCursor,
} from './custom_award_inbox_cursor';
import { celebrateCustomAwardOnShell } from './custom_award_shell_reveal';
import { registerCustomAwardHomeInboxPoke } from './custom_award_notify_poke';

const POLL_MS = 8_000;

export interface CustomAwardHomeInboxDeps {
  username: () => string | null;
  token: () => string | null;
  base: () => string;
  shellActive: () => boolean;
  onOpenMine: () => void;
}

function showEarnedCelebration(row: CustomAwardInboxRow): void {
  celebrateCustomAwardOnShell(row, { isRecipient: true });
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
      const since = readInboxCursor(inboxCursorKeyForUsername(user));
      const rows = await fetchCustomAwardInbox(token, deps.base(), since);
      if (!rows || rows.length === 0) return;
      let maxId = since;
      for (const row of rows) {
        maxId = Math.max(maxId, row.id);
        showEarnedCelebration(row);
      }
      writeInboxCursor(inboxCursorKeyForUsername(user), maxId);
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