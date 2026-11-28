// Validate and normalize a player's award clip. The upload is untrusted: it is
// matched against an allow-list of audio container signatures, then decoded and
// re-encoded by ffmpeg to a mono mp3 (which also strips metadata). ffmpeg reads the
// bytes from a pipe with every protocol except `pipe` disabled, so a crafted
// playlist or concat file cannot make it open local files or the network.

import {
  type ChildProcessByStdio,
  type ChildProcessWithoutNullStreams,
  spawn,
} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { USER_SOUND_MAX_SECONDS } from '../src/sim/friend_award_user_sound_rules';

export type AudioContainer = 'wav' | 'mp3' | 'ogg' | 'webm' | 'mp4' | 'flac' | 'aiff';

/** The container a clip claims by its leading bytes, or null when not an allowed audio type. */
export function sniffAudioContainer(b: Buffer): AudioContainer | null {
  if (b.length < 12) return null;
  const ascii = (from: number, to: number): string => b.toString('latin1', from, to);
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') return 'wav';
  if (ascii(0, 4) === 'OggS') return 'ogg';
  if (ascii(0, 4) === 'fLaC') return 'flac';
  if (ascii(0, 4) === 'FORM' && ascii(8, 12) === 'AIFF') return 'aiff';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'webm';
  if (ascii(4, 8) === 'ftyp') return 'mp4';
  if (ascii(0, 3) === 'ID3') return 'mp3';
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return 'mp3'; // MPEG / ADTS frame sync
  return null;
}

export function ffmpegBinary(): string {
  const fromEnv = String(process.env.FFMPEG_PATH ?? '').trim();
  if (fromEnv) return fromEnv;
  // The dev dependency ships a static binary; production hosts install ffmpeg or set FFMPEG_PATH.
  const bundled = path.join(process.cwd(), 'node_modules', 'ffmpeg-static', 'ffmpeg');
  return fs.existsSync(bundled) ? bundled : 'ffmpeg';
}

/** Integrated loudness a clip is brought to, matching the built-in sound library (about
 *  -15 LUFS median) so a quiet microphone take is not drowned out by the other alerts. */
export const TARGET_LUFS = -15;
const TARGET_TRUE_PEAK_DB = -1.5;
const TARGET_LRA = 11;

export interface LoudnessMeasure {
  input_i: string;
  input_tp: string;
  input_lra: string;
  input_thresh: string;
  target_offset: string;
}

/** The loudnorm analysis block ffmpeg prints on stderr, or null when it is missing or the clip is
 *  silent (every value must be a finite number, so "-inf" is rejected). */
export function parseLoudnormMeasure(stderr: string): LoudnessMeasure | null {
  const open = stderr.lastIndexOf('{');
  const close = stderr.lastIndexOf('}');
  if (open < 0 || close < open) return null;
  try {
    const raw = JSON.parse(stderr.slice(open, close + 1)) as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const key of ['input_i', 'input_tp', 'input_lra', 'input_thresh', 'target_offset']) {
      const n = Number(raw[key]);
      if (!Number.isFinite(n)) return null;
      out[key] = String(n);
    }
    return out as unknown as LoudnessMeasure;
  } catch {
    return null;
  }
}

const loudnormBase = `loudnorm=I=${TARGET_LUFS}:TP=${TARGET_TRUE_PEAK_DB}:LRA=${TARGET_LRA}`;

/** The ffmpeg `-af` filter: exact linear gain from a measurement, else loudnorm's one-pass mode. */
export function loudnormFilter(measure: LoudnessMeasure | null): string {
  if (!measure) return loudnormBase;
  return (
    `${loudnormBase}:measured_I=${measure.input_i}:measured_TP=${measure.input_tp}` +
    `:measured_LRA=${measure.input_lra}:measured_thresh=${measure.input_thresh}` +
    `:offset=${measure.target_offset}:linear=true`
  );
}

/** Pass one: analyse the clip's loudness (no output file). Null when it cannot be measured. */
function measureLoudness(
  bytes: Buffer,
  ffmpeg: string,
  timeoutMs: number,
): Promise<LoudnessMeasure | null> {
  return new Promise((resolve) => {
    let child: ChildProcessByStdio<Writable, null, Readable>;
    try {
      child = spawn(
        ffmpeg,
        [
          '-nostdin',
          '-hide_banner',
          '-protocol_whitelist',
          'pipe',
          '-i',
          'pipe:0',
          '-vn',
          '-sn',
          '-dn',
          '-t',
          String(USER_SOUND_MAX_SECONDS + 2),
          '-af',
          `${loudnormBase}:print_format=json`,
          '-f',
          'null',
          '-',
        ],
        { stdio: ['pipe', 'ignore', 'pipe'], timeout: timeoutMs },
      );
    } catch {
      resolve(null);
      return;
    }
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + String(chunk)).slice(-8000);
    });
    child.stdin.on('error', () => {});
    child.on('error', () => resolve(null));
    child.on('close', () => resolve(parseLoudnormMeasure(stderr)));
    child.stdin.end(bytes);
  });
}

export type TranscodeResult =
  | { ok: true; mp3: Buffer; seconds: number }
  | { ok: false; reason: 'unsupported' | 'too_long' | 'failed' };

const OUTPUT_CAP_BYTES = 4 * 1024 * 1024;
const MIN_MP3_BYTES = 256;
const HARD_TIMEOUT_MS = 20_000;
// A hair over the cap so encoder padding on a clip of exactly 10 s is not rejected.
const LENGTH_SLACK_S = 0.3;

/** The last `time=HH:MM:SS.ss` ffmpeg printed, in seconds (the decoded output length). */
export function lastFfmpegTimeSeconds(stderr: string): number | null {
  let seconds: number | null = null;
  for (const m of stderr.matchAll(/time=(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/g)) {
    seconds = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  }
  return seconds;
}

export async function transcodeUserClip(
  bytes: Buffer,
  opts: { ffmpeg?: string; timeoutMs?: number } = {},
): Promise<TranscodeResult> {
  if (sniffAudioContainer(bytes) === null) return { ok: false, reason: 'unsupported' };
  const ffmpeg = opts.ffmpeg ?? ffmpegBinary();
  const timeoutMs = opts.timeoutMs ?? HARD_TIMEOUT_MS;
  // Loudness is equalized so every player clip plays about as loud as the built-in alerts.
  const measure = await measureLoudness(bytes, ffmpeg, timeoutMs);
  return encodeClip(bytes, ffmpeg, timeoutMs, measure);
}

function encodeClip(
  bytes: Buffer,
  ffmpeg: string,
  timeoutMs: number,
  measure: LoudnessMeasure | null,
): Promise<TranscodeResult> {
  return new Promise((resolve) => {
    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(
        ffmpeg,
        [
          '-nostdin',
          '-hide_banner',
          '-v',
          'error',
          '-stats',
          '-protocol_whitelist',
          'pipe',
          '-i',
          'pipe:0',
          '-vn',
          '-sn',
          '-dn',
          '-map_metadata',
          '-1',
          // Stop decoding a little past the cap: enough to tell "too long" without
          // spending time on a long file.
          '-t',
          String(USER_SOUND_MAX_SECONDS + 2),
          '-af',
          loudnormFilter(measure),
          '-ac',
          '1',
          '-ar',
          '44100',
          '-b:a',
          '96k',
          '-f',
          'mp3',
          'pipe:1',
        ],
        { stdio: ['pipe', 'pipe', 'pipe'], timeout: timeoutMs },
      );
    } catch {
      resolve({ ok: false, reason: 'failed' });
      return;
    }
    const out: Buffer[] = [];
    let outBytes = 0;
    let stderr = '';
    let settled = false;
    const finish = (result: TranscodeResult): void => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    child.stdout.on('data', (chunk: Buffer) => {
      outBytes += chunk.length;
      if (outBytes > OUTPUT_CAP_BYTES) {
        child.kill('SIGKILL');
        finish({ ok: false, reason: 'failed' });
        return;
      }
      out.push(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + String(chunk)).slice(-8000);
    });
    child.stdin.on('error', () => {}); // ffmpeg may exit before reading everything
    child.on('error', () => finish({ ok: false, reason: 'failed' }));
    child.on('close', () => {
      const mp3 = Buffer.concat(out);
      const seconds = lastFfmpegTimeSeconds(stderr);
      if (mp3.length < MIN_MP3_BYTES || seconds === null) {
        finish({ ok: false, reason: 'unsupported' });
        return;
      }
      if (seconds > USER_SOUND_MAX_SECONDS + LENGTH_SLACK_S) {
        finish({ ok: false, reason: 'too_long' });
        return;
      }
      finish({ ok: true, mp3, seconds: Math.round(seconds * 100) / 100 });
    });
    child.stdin.end(bytes);
  });
}
