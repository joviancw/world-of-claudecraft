// Website shell gate: hide Play/Download until GET /api/status web_play unlocks.

import { syncFriendAwardsNavVisible } from './friend_awards_board';
import { formatNumber, t } from './i18n';
import {
  paintWebPlayLaunchFinale,
  WEB_PLAY_FINALE_GO_MS,
  webPlayFinaleLabel,
  webPlayFinaleTick,
} from './web_play_launch_finale';
import {
  playWebPlayLaunchFinaleGoStinger,
  playWebPlayLaunchFinaleSfx,
  preloadWebPlayLaunchFinaleSfx,
  resetWebPlayLaunchFinaleSfx,
} from './web_play_launch_finale_sfx';

export const WEB_PLAY_GATED_BODY_CLASS = 'web-play-gated';
export const WEB_PLAY_LAUNCH_BANNER_ID = 'web-play-launch-banner';
export const WEB_PLAY_LAUNCH_POLL_MS = 3000;

let webPlayFinaleGoUntilMs = 0;
let webPlayLaunchChromePhase: WebPlayLaunchPhase | null = null;
let webPlayLaunchPhaseTracked: WebPlayLaunchPhase = 'off';

/** Start panels that must not open while the web play launch gate is locked. */
export const WEB_PLAY_BLOCKED_PLAY_PANEL_IDS = new Set([
  'mode-select',
  'realm-panel',
  'charselect-panel',
  'charcreate-panel',
  'offline-select',
]);

export function getWebPlayLaunchPhase(): WebPlayLaunchPhase {
  return webPlayLaunchPhaseTracked;
}

/** Arms the GO overlay when the client sees countdown flip to live (1 Hz tick or status poll). */
export function shouldArmWebPlayFinaleGoOnPhase(
  prev: WebPlayLaunchPhase | null,
  next: WebPlayLaunchPhase,
): boolean {
  return prev === 'countdown' && next === 'live';
}

export type WebPlayLaunchPhase = 'off' | 'awards_only' | 'countdown' | 'live';

export interface WebPlayStatusArm {
  locked: boolean;
  unlock_at_ms?: number;
}

export interface WebPlayLaunchView {
  phase: WebPlayLaunchPhase;
  unlock_at_ms: number | null;
}

const PLAY_HIDE_SELECTORS = ['#nav-btn-play', '#nav-btn-download', '#btn-play'] as const;

export function parseWebPlayStatus(statusDoc: Record<string, unknown>): WebPlayStatusArm | null {
  const raw = statusDoc.web_play;
  if (typeof raw !== 'object' || raw === null) return null;
  const locked = (raw as { locked?: unknown }).locked === true;
  const unlockRaw = (raw as { unlock_at_ms?: unknown }).unlock_at_ms;
  const unlock_at_ms =
    typeof unlockRaw === 'number' && Number.isFinite(unlockRaw) ? unlockRaw : undefined;
  return { locked, unlock_at_ms };
}

export function webPlayLaunchPhase(
  nowMs: number,
  arm: WebPlayStatusArm | null,
): WebPlayLaunchPhase {
  if (!arm) return 'off';
  if (!arm.locked) return 'live';
  if (arm.unlock_at_ms !== undefined && nowMs < arm.unlock_at_ms) return 'countdown';
  if (arm.unlock_at_ms !== undefined && nowMs >= arm.unlock_at_ms) return 'live';
  return 'awards_only';
}

export function webPlayLaunchView(
  nowMs: number,
  statusDoc: Record<string, unknown>,
): WebPlayLaunchView {
  const arm = parseWebPlayStatus(statusDoc);
  const phase = webPlayLaunchPhase(nowMs, arm);
  const unlock_at_ms =
    arm?.unlock_at_ms !== undefined && Number.isFinite(arm.unlock_at_ms) ? arm.unlock_at_ms : null;
  return { phase, unlock_at_ms };
}

export function webPlayLaunchIsLocked(phase: WebPlayLaunchPhase): boolean {
  return phase === 'awards_only' || phase === 'countdown';
}

export function webPlayCountdownRemainingMs(nowMs: number, unlockAtMs: number | null): number {
  if (unlockAtMs === null) return 0;
  return Math.max(0, unlockAtMs - nowMs);
}

export function formatWebPlayCountdownClock(totalMs: number): string {
  const totalSeconds = Math.ceil(totalMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${formatNumber(hours)}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${formatNumber(minutes)}:${String(seconds).padStart(2, '0')}`;
}

export function ensureWebPlayLaunchBanner(doc: Document): HTMLElement | null {
  let banner = doc.getElementById(WEB_PLAY_LAUNCH_BANNER_ID);
  if (!banner) {
    banner = doc.createElement('div');
    banner.id = WEB_PLAY_LAUNCH_BANNER_ID;
    banner.className = 'web-play-launch-banner';
    banner.setAttribute('role', 'status');
    banner.setAttribute('hidden', '');
    const header = doc.querySelector('.homepage-header');
    if (header?.parentElement) {
      header.parentElement.insertBefore(banner, header.nextSibling);
    } else {
      doc.body.prepend(banner);
    }
  }
  return banner;
}

function setPlayChromeHidden(doc: Document, hidden: boolean): void {
  doc.body.classList.toggle(WEB_PLAY_GATED_BODY_CLASS, hidden);
  for (const sel of PLAY_HIDE_SELECTORS) {
    const el = doc.querySelector(sel);
    el?.toggleAttribute('hidden', hidden);
  }
}

function bannerMessage(phase: WebPlayLaunchPhase, remainingMs: number): string {
  if (phase === 'awards_only') return t('shellLaunch.awardsOnlyLead');
  if (phase === 'countdown') {
    return t('shellLaunch.countdown', { time: formatWebPlayCountdownClock(remainingMs) });
  }
  return '';
}

export interface ApplyWebPlayLaunchChromeArgs {
  doc?: Document;
  phase: WebPlayLaunchPhase;
  unlockAtMs: number | null;
  nowMs?: number;
}

export function applyWebPlayLaunchChrome({
  doc = document,
  phase,
  unlockAtMs,
  nowMs = Date.now(),
}: ApplyWebPlayLaunchChromeArgs): void {
  webPlayLaunchPhaseTracked = phase;
  const locked = webPlayLaunchIsLocked(phase);
  setPlayChromeHidden(doc, locked);
  if (phase !== 'off') syncFriendAwardsNavVisible(true);

  const banner = ensureWebPlayLaunchBanner(doc);
  if (banner) {
    const showBanner = phase === 'awards_only' || phase === 'countdown';
    banner.toggleAttribute('hidden', !showBanner);
    if (showBanner) {
      const remaining = webPlayCountdownRemainingMs(
        nowMs,
        phase === 'countdown' ? unlockAtMs : null,
      );
      banner.textContent = bannerMessage(phase, remaining);
    } else {
      banner.textContent = '';
    }
  }

  const reduceMotion =
    typeof doc.matchMedia === 'function' &&
    doc.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const allowFinaleSound = !reduceMotion;
  if (shouldArmWebPlayFinaleGoOnPhase(webPlayLaunchChromePhase, phase)) {
    armWebPlayFinaleGoFlash(nowMs);
    preloadWebPlayLaunchFinaleSfx();
    playWebPlayLaunchFinaleGoStinger(allowFinaleSound);
  }
  if (phase === 'awards_only' || phase === 'off') {
    resetWebPlayLaunchFinaleSfx();
    webPlayFinaleGoUntilMs = 0;
  }
  webPlayLaunchChromePhase = phase;

  let finaleTick = webPlayFinaleTick(nowMs, unlockAtMs, phase);
  if (finaleTick === 5) preloadWebPlayLaunchFinaleSfx();
  if (finaleTick === 'hidden' && phase === 'live' && nowMs < webPlayFinaleGoUntilMs) {
    finaleTick = 'go';
  }
  if (phase === 'live' && finaleTick !== 'go') {
    webPlayFinaleGoUntilMs = 0;
  }
  const finaleLabel = webPlayFinaleLabel(finaleTick, t('shellLaunch.finaleGo'));
  paintWebPlayLaunchFinale(doc, finaleTick, finaleLabel, reduceMotion);
  if (finaleTick !== 'go') {
    playWebPlayLaunchFinaleSfx(finaleTick, allowFinaleSound);
  }
}

/** Call when play just unlocked so the GO flash can outlive the last tick. */
export function armWebPlayFinaleGoFlash(nowMs = Date.now()): void {
  webPlayFinaleGoUntilMs = nowMs + WEB_PLAY_FINALE_GO_MS;
}

export type WebPlayLaunchPollerStop = () => void;

export function createWebPlayLaunchPoller(
  fetchStatus: () => Promise<Record<string, unknown>>,
  onUpdate: (view: WebPlayLaunchView) => void,
  intervalMs = WEB_PLAY_LAUNCH_POLL_MS,
  /** Countdown banner refresh only; must not reload panels or re-navigate. */
  onTick?: (view: WebPlayLaunchView) => void,
): WebPlayLaunchPollerStop {
  let stopped = false;
  let pollTimer: ReturnType<typeof setTimeout> | null = null;
  let tickTimer: ReturnType<typeof setInterval> | null = null;
  let lastStatus: Record<string, unknown> | null = null;

  const viewNow = (): WebPlayLaunchView | null =>
    lastStatus ? webPlayLaunchView(Date.now(), lastStatus) : null;

  const tick = () => {
    const view = viewNow();
    if (!view) return;
    (onTick ?? onUpdate)(view);
  };

  const poll = async () => {
    if (stopped) return;
    try {
      lastStatus = await fetchStatus();
      const view = viewNow();
      if (view) onUpdate(view);
    } catch {
      // Status fetch failures leave the last applied gate in place.
    }
    if (!stopped) {
      pollTimer = setTimeout(() => {
        void poll();
      }, intervalMs);
    }
  };

  void poll();
  tickTimer = setInterval(tick, 1000);

  return () => {
    stopped = true;
    if (pollTimer !== null) clearTimeout(pollTimer);
    if (tickTimer !== null) clearInterval(tickTimer);
  };
}

export async function syncWebPlayLaunchFromStatus(
  fetchStatus: () => Promise<Record<string, unknown>>,
  nowMs = Date.now(),
): Promise<WebPlayLaunchView> {
  const doc = await fetchStatus();
  const view = webPlayLaunchView(nowMs, doc);
  applyWebPlayLaunchChrome({ phase: view.phase, unlockAtMs: view.unlock_at_ms, nowMs });
  return view;
}
