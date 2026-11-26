// Poll realm-wide friend-award grants for shell toasts and in-game fan-out.

import { fetchCustomAwardActivity } from '../net/custom_award_activity_client';
import type { CustomAwardInboxRow } from '../world_api/deeds';
import { readInboxCursor, writeInboxCursor } from './custom_award_inbox_cursor';
import { customAwardInboxForOwnedCharacter } from './custom_award_inbox_recipient';
import { registerCustomAwardRealmActivityPoke } from './custom_award_notify_poke';
import { celebrateCustomAwardOnShell } from './custom_award_shell_reveal';
import type { Hud } from './hud';

const POLL_MS = 8_000;

export function realmActivityCursorKey(username: string): string {
  return `woc_friend_award_activity_since:${username}`;
}

/** Shell toasts for grants to your characters are owned by the account inbox poll. */
export function filterRealmActivityForShell(
  rows: readonly CustomAwardInboxRow[],
  ownedCharacterIds: readonly number[],
): CustomAwardInboxRow[] {
  return rows.filter((row) => !customAwardInboxForOwnedCharacter(row, ownedCharacterIds));
}

export interface CustomAwardRealmActivityDeps {
  username: () => string | null;
  token: () => string | null;
  base: () => string;
  signedIn: () => boolean;
  hud: () => Hud | null;
  ownedCharacterIds: () => Promise<number[]>;
}

export function startCustomAwardRealmActivity(deps: CustomAwardRealmActivityDeps): () => void {
  let timer: number | null = null;
  let running = false;

  const tick = async () => {
    if (running) return;
    if (!deps.signedIn()) return;
    const user = deps.username();
    const token = deps.token();
    if (!user || !token) return;
    running = true;
    try {
      const key = realmActivityCursorKey(user);
      const since = readInboxCursor(key);
      const rows = await fetchCustomAwardActivity(token, deps.base(), since);
      if (!rows || rows.length === 0) return;
      let maxId = since;
      const inWorld = document.body.classList.contains('game-active');
      const hud = deps.hud();
      const capped = rows.length > 8 ? rows.slice(-8) : rows;
      const ownedCharacterIds = inWorld ? [] : await deps.ownedCharacterIds();
      const toShow = inWorld ? capped : filterRealmActivityForShell(capped, ownedCharacterIds);
      for (const row of rows) maxId = Math.max(maxId, row.id);
      for (const row of toShow) {
        if (inWorld && hud) hud.customAwards.realmActivity(row);
        else celebrateCustomAwardOnShell(row, { isRecipient: false });
      }
      writeInboxCursor(key, maxId);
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
    if (document.visibilityState === 'visible' && deps.signedIn() && deps.token()) void tick();
  };
  document.addEventListener('visibilitychange', onVis);
  if (deps.signedIn() && deps.token()) start();
  registerCustomAwardRealmActivityPoke(() => void tick());

  return () => {
    registerCustomAwardRealmActivityPoke(() => {});
    stop();
    document.removeEventListener('visibilitychange', onVis);
  };
}
