// Microphone capture for the My sounds tab: MediaRecorder with a hard stop at the clip
// cap. The caller gets the recorded Blob; the server still decodes and re-checks it.

import { USER_SOUND_MAX_SECONDS } from '../../sim/friend_award_user_sound_rules';
import {
  pickRecorderMime,
  type RecorderAvailability,
  recorderAvailability,
  recordingIsOver,
  recordingSecondsLeft,
} from './sound_recorder_core';

// Stop a little before the cap: a recorder overshoots by up to a tick, and the server
// rejects anything past the cap by more than its small rounding allowance.
const STOP_MARGIN_S = 0.3;

export type RecorderFailure = 'insecure' | 'unsupported' | 'denied';

export interface ActiveRecording {
  /** Stop early; the result promise then resolves with what was captured. */
  stop(): void;
  result: Promise<Blob | null>;
}

export function recorderAvailabilityNow(): RecorderAvailability {
  const hasMediaRecorder = typeof MediaRecorder !== 'undefined';
  return recorderAvailability({
    secureContext: typeof window === 'undefined' || window.isSecureContext !== false,
    hasMediaDevices:
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getUserMedia === 'function',
    hasMediaRecorder,
    mime: hasMediaRecorder ? pickRecorderMime((m) => MediaRecorder.isTypeSupported(m)) : null,
  });
}

/** Ask for the microphone and start recording; ticks every 100 ms with the seconds left. */
export async function startRecording(
  onTick: (secondsLeft: number) => void,
): Promise<ActiveRecording | RecorderFailure> {
  const availability = recorderAvailabilityNow();
  if (availability !== 'ok') return availability;
  const mime = pickRecorderMime((m) => MediaRecorder.isTypeSupported(m));
  if (!mime) return 'unsupported';
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    return 'denied';
  }
  const recorder = new MediaRecorder(stream, { mimeType: mime });
  const chunks: Blob[] = [];
  const startedAt = performance.now();
  recorder.addEventListener('dataavailable', (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  });
  const result = new Promise<Blob | null>((resolve) => {
    recorder.addEventListener('stop', () => {
      clearInterval(timer);
      for (const track of stream.getTracks()) track.stop(); // release the microphone
      resolve(chunks.length > 0 ? new Blob(chunks, { type: mime }) : null);
    });
  });
  const timer = setInterval(() => {
    const elapsed = performance.now() - startedAt;
    onTick(recordingSecondsLeft(elapsed, USER_SOUND_MAX_SECONDS));
    if (
      recordingIsOver(elapsed, USER_SOUND_MAX_SECONDS - STOP_MARGIN_S) &&
      recorder.state === 'recording'
    ) {
      recorder.stop();
    }
  }, 100);
  recorder.start();
  onTick(USER_SOUND_MAX_SECONDS);
  return {
    stop: () => {
      if (recorder.state === 'recording') recorder.stop();
    },
    result,
  };
}
