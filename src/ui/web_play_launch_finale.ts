// Final 5 seconds before play unlock: big centered 5,4,3,2,1 (and a short GO).

import type { WebPlayLaunchPhase } from './web_play_launch_gate';

export const WEB_PLAY_FINALE_MAX_SECOND = 5;
export const WEB_PLAY_FINALE_GO_MS = 2200;
export const WEB_PLAY_LAUNCH_FINALE_ID = 'web-play-launch-finale';

export type WebPlayFinaleTick = 'hidden' | 'go' | 1 | 2 | 3 | 4 | 5;

export function webPlayFinaleTick(
  nowMs: number,
  unlockAtMs: number | null,
  phase: WebPlayLaunchPhase,
): WebPlayFinaleTick {
  if (phase !== 'countdown' || unlockAtMs === null) return 'hidden';
  const remainingMs = unlockAtMs - nowMs;
  if (remainingMs <= 0) return 'go';
  const sec = Math.ceil(remainingMs / 1000);
  if (sec > WEB_PLAY_FINALE_MAX_SECOND) return 'hidden';
  if (sec <= 0) return 'go';
  return sec as 1 | 2 | 3 | 4 | 5;
}

export function webPlayFinaleLabel(tick: WebPlayFinaleTick, goText: string): string {
  if (tick === 'hidden') return '';
  if (tick === 'go') return goText;
  return String(tick);
}

export interface WebPlayFinaleHost {
  getElementById(id: string): HTMLElement | null;
  createElement(tag: string): HTMLElement;
  body: HTMLElement;
  matchMedia?(query: string): MediaQueryList;
}

export function ensureWebPlayLaunchFinale(doc: WebPlayFinaleHost): HTMLElement {
  let root = doc.getElementById(WEB_PLAY_LAUNCH_FINALE_ID);
  if (!root) {
    root = doc.createElement('div');
    root.id = WEB_PLAY_LAUNCH_FINALE_ID;
    root.className = 'web-play-launch-finale';
    root.setAttribute('hidden', '');
    root.setAttribute('aria-hidden', 'true');
    const inner = doc.createElement('div');
    inner.className = 'web-play-launch-finale__inner';
    const ring = doc.createElement('div');
    ring.className = 'web-play-launch-finale__ring';
    ring.setAttribute('aria-hidden', 'true');
    const digit = doc.createElement('div');
    digit.className = 'web-play-launch-finale__digit';
    digit.setAttribute('role', 'status');
    inner.append(ring, digit);
    root.append(inner);
    doc.body.append(root);
  }
  return root;
}

export function paintWebPlayLaunchFinale(
  doc: WebPlayFinaleHost,
  tick: WebPlayFinaleTick,
  label: string,
  reduceMotion: boolean,
): void {
  const root = ensureWebPlayLaunchFinale(doc);
  const digit = root.querySelector<HTMLElement>('.web-play-launch-finale__digit');
  if (!digit) return;

  if (tick === 'hidden' || !label) {
    root.setAttribute('hidden', '');
    root.setAttribute('aria-hidden', 'true');
    digit.textContent = '';
    digit.classList.remove('is-go');
    root.classList.remove('is-go');
    root.dataset.tick = '';
    return;
  }

  root.removeAttribute('hidden');
  root.setAttribute('aria-hidden', 'false');
  const isGo = tick === 'go';
  digit.textContent = label;
  digit.classList.toggle('is-go', isGo);
  root.classList.toggle('is-go', isGo);
  const prev = root.dataset.tick ?? '';
  root.dataset.tick = isGo ? 'go' : String(tick);
  if (!reduceMotion && prev !== root.dataset.tick) {
    root.classList.remove('is-pulse');
    // Force reflow so the pop animation replays each second.
    void root.offsetWidth;
    root.classList.add('is-pulse');
  }
}