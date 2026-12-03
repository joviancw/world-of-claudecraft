// Durable website play-launch unlock time in world_state (per realm). The game
// server and the npm admin script both read/write here so operators need not call
// POST /internal/web-play-countdown.

import type { Pool } from 'pg';
import { loadWorldState, saveWorldState } from './db';
import { startWebPlayCountdownAt } from './web_play_launch';

export const WEB_PLAY_LAUNCH_KEY_PREFIX = 'web_play_launch:';

export type WebPlayLaunchStored = { unlock_at_ms: number | null };

export function webPlayLaunchWorldStateKey(realm: string): string {
  return `${WEB_PLAY_LAUNCH_KEY_PREFIX}${realm}`;
}

export async function loadWebPlayLaunchUnlockAtMs(realm: string): Promise<number | null> {
  const row = await loadWorldState<WebPlayLaunchStored>(webPlayLaunchWorldStateKey(realm));
  const v = row?.unlock_at_ms;
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export async function saveWebPlayLaunchUnlockAt(realm: string, unlockAtMs: number): Promise<void> {
  await saveWorldState(webPlayLaunchWorldStateKey(realm), { unlock_at_ms: unlockAtMs });
}

/** Operator script entry: persist a new countdown for this realm. */
export async function adminStartWebPlayCountdown(
  pool: Pool,
  realm: string,
  durationSeconds: number,
): Promise<{ started: boolean; active: boolean; unlock_at_ms: number | null }> {
  const current = await loadWebPlayLaunchUnlockAtMs(realm);
  const nowMs = Date.now();
  const result = startWebPlayCountdownAt(nowMs, durationSeconds, current);
  if (result.started && result.unlock_at_ms !== null) {
    await saveWorldState(webPlayLaunchWorldStateKey(realm), {
      unlock_at_ms: result.unlock_at_ms,
    });
  }
  return result;
}

/** Clear a scheduled unlock (back to awards-only until a new countdown is set). */
export async function adminClearWebPlayLaunchCountdown(realm: string): Promise<void> {
  await saveWorldState(webPlayLaunchWorldStateKey(realm), { unlock_at_ms: null });
}