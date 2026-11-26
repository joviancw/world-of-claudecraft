// Title-picked friend-award alert clip (server static route), hard-capped at 10s.

import { audio } from './audio';

export const FRIEND_AWARD_ALERT_MAX_MS = 10_000;

export interface FriendAwardAlertAudioHandle {
  stop(): void;
}

/** Play a remote clip; returns a stop handle (no-op if url missing). */
export function playFriendAwardAlert(url: string): FriendAwardAlertAudioHandle {
  const empty: FriendAwardAlertAudioHandle = { stop() {} };
  const trimmed = url.trim();
  if (!trimmed) return empty;
  audio.init();
  const el = new Audio(trimmed);
  el.preload = 'auto';
  let stopped = false;
  let capTimer: ReturnType<typeof setTimeout> | null = null;
  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    if (capTimer !== null) {
      clearTimeout(capTimer);
      capTimer = null;
    }
    el.pause();
    el.currentTime = 0;
    el.src = '';
  };
  el.addEventListener('error', stop, { once: true });
  void el.play().catch(() => stop());
  capTimer = setTimeout(stop, FRIEND_AWARD_ALERT_MAX_MS);
  return { stop };
}