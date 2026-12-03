// Website shell play/download gate: synced countdown via GET /api/status and
// POST /internal/web-play-countdown. In-memory only (see DEPLOY.md).

export const WEB_PLAY_GATE_ENV = 'WEB_PLAY_GATE';
export const WEB_PLAY_COUNTDOWN_MIN_SECONDS = 1;
export const WEB_PLAY_COUNTDOWN_MAX_SECONDS = 86_400;

export function webPlayGateEnabledFromEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[WEB_PLAY_GATE_ENV] === '1';
}

export interface WebPlayLaunchSnapshot {
  enabled: boolean;
  locked: boolean;
  unlock_at_ms: number | null;
}

export interface WebPlayLaunchStatusArm {
  locked: boolean;
  unlock_at_ms?: number;
}

export interface WebPlayCountdownStartResult {
  started: boolean;
  active: boolean;
  unlock_at_ms: number | null;
}

export function webPlayLaunchSnapshot(
  gateEnabled: boolean,
  unlockAtMs: number | null,
  nowMs: number,
): WebPlayLaunchSnapshot {
  if (!gateEnabled) {
    return { enabled: false, locked: false, unlock_at_ms: null };
  }
  const locked = unlockAtMs === null || nowMs < unlockAtMs;
  return { enabled: true, locked, unlock_at_ms: unlockAtMs };
}

/** Public /api/status arm; null when the gate is off. */
export function webPlayLaunchStatusArm(
  gateEnabled: boolean,
  unlockAtMs: number | null,
  nowMs: number,
): WebPlayLaunchStatusArm | null {
  const snap = webPlayLaunchSnapshot(gateEnabled, unlockAtMs, nowMs);
  if (!snap.enabled) return null;
  const arm: WebPlayLaunchStatusArm = { locked: snap.locked };
  if (unlockAtMs !== null) arm.unlock_at_ms = unlockAtMs;
  return arm;
}

export function parseWebPlayCountdownDurationSeconds(
  body: unknown,
): { ok: true; durationSeconds: number } | { ok: false; error: string } {
  if (typeof body !== 'object' || body === null) {
    return { ok: false, error: 'json.malformed' };
  }
  const raw = (body as { duration_seconds?: unknown }).duration_seconds;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return { ok: false, error: 'json.malformed' };
  }
  const durationSeconds = Math.floor(raw);
  if (
    durationSeconds < WEB_PLAY_COUNTDOWN_MIN_SECONDS ||
    durationSeconds > WEB_PLAY_COUNTDOWN_MAX_SECONDS
  ) {
    return { ok: false, error: 'json.malformed' };
  }
  return { ok: true, durationSeconds };
}

export function startWebPlayCountdownAt(
  nowMs: number,
  durationSeconds: number,
  currentUnlockAtMs: number | null,
): WebPlayCountdownStartResult {
  if (currentUnlockAtMs !== null && nowMs < currentUnlockAtMs) {
    return {
      started: false,
      active: true,
      unlock_at_ms: currentUnlockAtMs,
    };
  }
  const unlock_at_ms = nowMs + durationSeconds * 1000;
  return {
    started: true,
    active: true,
    unlock_at_ms,
  };
}
