// Pure rules for the microphone recorder: which container the browser can record,
// how much time is left, and how a length reads. DOM-free so a test imports it.

import { USER_SOUND_MAX_SECONDS } from '../../sim/friend_award_user_sound_rules';

/** Preferred recording containers, best first (Safari only records mp4). */
export const RECORDER_MIME_PREFERENCE: readonly string[] = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/mp4',
];

export function pickRecorderMime(isSupported: (mime: string) => boolean): string | null {
  return RECORDER_MIME_PREFERENCE.find((m) => isSupported(m)) ?? null;
}

/** Whole seconds left before the recording stops itself (never below 0). */
export function recordingSecondsLeft(
  elapsedMs: number,
  maxSeconds: number = USER_SOUND_MAX_SECONDS,
): number {
  return Math.max(0, Math.ceil(maxSeconds - elapsedMs / 1000));
}

export function recordingIsOver(
  elapsedMs: number,
  maxSeconds: number = USER_SOUND_MAX_SECONDS,
): boolean {
  return elapsedMs >= maxSeconds * 1000;
}

/** A clip length like "3.2" (one decimal; the unit comes from the i18n string). */
export function clipSecondsText(seconds: number): string {
  return (Math.round(Math.max(0, seconds) * 10) / 10).toFixed(1);
}

export type RecorderAvailability = 'ok' | 'insecure' | 'unsupported';

/** Why recording can or cannot start. Browsers only expose the microphone on https or localhost. */
export function recorderAvailability(env: {
  secureContext: boolean;
  hasMediaDevices: boolean;
  hasMediaRecorder: boolean;
  mime: string | null;
}): RecorderAvailability {
  if (!env.secureContext) return 'insecure';
  if (!env.hasMediaDevices || !env.hasMediaRecorder || env.mime === null) return 'unsupported';
  return 'ok';
}
