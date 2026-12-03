// Launch finale hits: sampled duel countdown ticks that ramp up, plus a GO stinger.

import { sfx } from '../game/sfx';
import type { WebPlayFinaleTick } from './web_play_launch_finale';

let lastAudibleTick: WebPlayFinaleTick | null = null;
let finaleClipsPrimed = false;

const FINALE_CLIP_KEYS = [
  'ui_duel_countdown',
  'ui_duel_start',
  'ui_level_up',
  'ui_ready_check',
] as const;

export function resetWebPlayLaunchFinaleSfx(): void {
  lastAudibleTick = null;
}

export function preloadWebPlayLaunchFinaleSfx(): void {
  if (finaleClipsPrimed) return;
  finaleClipsPrimed = true;
  try {
    sfx.init();
    for (const key of FINALE_CLIP_KEYS) sfx.preload(key);
  } catch {
    finaleClipsPrimed = false;
  }
}

export function playWebPlayLaunchFinaleGoStinger(allowSound: boolean): void {
  if (!allowSound) return;
  lastAudibleTick = 'go';
  try {
    sfx.init();
    preloadWebPlayLaunchFinaleSfx();
    sfx.playUi('ui_duel_start', { jitter: false, gain: 1.55, cooldown: 0 });
    sfx.playUi('ui_level_up', { jitter: false, gain: 0.95, cooldown: 0 });
  } catch {
    // Autoplay or load failures are silent.
  }
}

export function playWebPlayLaunchFinaleSfx(tick: WebPlayFinaleTick, allowSound: boolean): void {
  if (!allowSound || tick === 'hidden') {
    if (tick === 'hidden') lastAudibleTick = null;
    return;
  }
  if (tick === 'go') {
    if (lastAudibleTick !== 'go') playWebPlayLaunchFinaleGoStinger(true);
    return;
  }
  if (tick === lastAudibleTick) return;
  lastAudibleTick = tick;

  try {
    sfx.init();
    preloadWebPlayLaunchFinaleSfx();
  } catch {
    return;
  }

  const step = tick;
  const gain = 0.72 + (6 - step) * 0.16;
  const rate = 0.84 + (6 - step) * 0.07;
  sfx.playUi('ui_duel_countdown', { jitter: false, gain, rate, cooldown: 0.15 });
  if (step <= 2) {
    sfx.playUi('ui_ready_check', { jitter: false, gain: 0.35 + (3 - step) * 0.12, cooldown: 0.12 });
  }
}
