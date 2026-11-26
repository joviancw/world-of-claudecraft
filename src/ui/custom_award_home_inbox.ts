// Homepage poll for newly earned friend awards while logged in on the shell.

import { fetchCustomAwardInbox } from '../net/custom_award_inbox_client';
import type { CustomAwardInboxRow } from '../world_api/deeds';
import { readAccountInboxCursor, writeAccountInboxCursor } from './custom_award_inbox_cursor';
import { celebrateCustomAwardOnShell } from './custom_award_shell_reveal';
import { customAwardInboxForOwnedCharacter } from './custom_award_inbox_recipient';
import { registerCustomAwardHomeInboxPoke } from './custom_award_notify_poke';

const POLL_MS = 8_000;

export interface CustomAwardHomeInboxDeps {
  username: () => string | null;
  token: () => string | null;
  base: () => string;
  shellActive: () => boolean;
  ownedCharacterIds: () => Promise<number[]>;
  onOpenMine: () => void;
}

function showInboxCelebration(row: CustomAwardInboxRow, ownedCharacterIds: readonly number[]): void {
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
      const rows = await fetchCustomAwardInbox(token, deps.base(), since);
      if (!rows || rows.length === 0) return;
      let maxId = since;
      for (const row of rows) {
        maxId = Math.max(maxId, row.id);
        showInboxCelebration(row, ownedCharacterIds);
      }
      writeAccountInboxCursor(user, maxId);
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