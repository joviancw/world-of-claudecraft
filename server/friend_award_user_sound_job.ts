// Background: label a player's clip with what it sounds like (CLAP) and what it says
// (Whisper), both via the local mystants_sounds/tag_clip.py, so the sound picker can match it to an award. When
// the local labeler is not installed the clip is marked ready with no labels, so
// it is still usable by its name.

import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { cleanUserSoundTranscript } from '../src/sim/friend_award_user_sound_rules';
import { friendAwardClipLabelerConfig } from './friend_award_sound_config';
import type { FriendAwardUserSoundsStore } from './friend_award_user_sounds_db';

/** Loading CLAP dominates (about 15 s warm); a hung labeler must not hold the queue. */
export const LABEL_HARD_TIMEOUT_MS = 240_000;

export interface LabelerOutput {
  labels: string[];
  /** What is said in the clip (speech to text); '' when none or when the labeler predates it. */
  transcript: string;
}

export function parseLabelerStdout(stdout: string): LabelerOutput | null {
  for (const line of stdout.trim().split('\n').reverse()) {
    const text = line.trim();
    if (!text.startsWith('{')) continue;
    try {
      const parsed = JSON.parse(text) as { labels?: unknown; transcript?: unknown };
      if (!Array.isArray(parsed.labels)) return null;
      return {
        labels: parsed.labels.filter((l): l is string => typeof l === 'string'),
        transcript: cleanUserSoundTranscript(parsed.transcript),
      };
    } catch {
      return null;
    }
  }
  return null;
}

function runLabeler(python: string, script: string, file: string, cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(python, [script, file], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: LABEL_HARD_TIMEOUT_MS,
    });
    let out = '';
    let err = '';
    child.stdout?.on('data', (c) => {
      out += String(c);
    });
    child.stderr?.on('data', (c) => {
      err = (err + String(c)).slice(-2000);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(out);
      else reject(new Error(err.trim().split('\n').pop() || `tag_clip exit ${code}`));
    });
  });
}

const queued = new Set<number>();
const queue: Array<{ store: FriendAwardUserSoundsStore; id: number }> = [];
let draining = false;

async function labelOne(store: FriendAwardUserSoundsStore, id: number): Promise<void> {
  const cfg = friendAwardClipLabelerConfig();
  if (!cfg) {
    await store.setLabels(id, 'ready', []);
    return;
  }
  const mp3 = await store.getAudio(id);
  if (!mp3) return; // deleted while queued
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'woc-clip-'));
  try {
    const file = path.join(dir, 'clip.mp3');
    await fs.writeFile(file, mp3, { mode: 0o600 });
    const result = parseLabelerStdout(
      await runLabeler(cfg.python, cfg.scriptPath, file, cfg.mystantsDir),
    );
    if (result === null) throw new Error('labeler returned no JSON');
    await store.setLabels(id, 'ready', result.labels, result.transcript);
    console.info(
      `[friend_award_user_sound] clip ${id}: labelled ${JSON.stringify(result.labels)}` +
        ` says ${JSON.stringify(result.transcript)}`,
    );
  } catch (e) {
    console.error(`[friend_award_user_sound] clip ${id}: labelling failed:`, e);
    // Failed labelling still leaves a usable clip (picked by its name only).
    await store.setLabels(id, 'failed', []);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

async function drain(): Promise<void> {
  if (draining) return;
  draining = true;
  try {
    while (queue.length > 0) {
      const job = queue.shift();
      if (!job) break;
      try {
        await labelOne(job.store, job.id);
      } catch (e) {
        console.error(`[friend_award_user_sound] clip ${job.id}:`, e);
      } finally {
        queued.delete(job.id);
      }
    }
  } finally {
    draining = false;
  }
}

export function enqueueUserSoundLabeling(store: FriendAwardUserSoundsStore, id: number): void {
  if (queued.has(id)) return;
  queued.add(id);
  queue.push({ store, id });
  void drain();
}

/** Re-queue clips whose labelling was interrupted by a restart. */
export async function resumePendingUserSoundLabeling(
  store: FriendAwardUserSoundsStore,
): Promise<void> {
  const ids = await store.listPendingIds();
  for (const id of ids) enqueueUserSoundLabeling(store, id);
}
