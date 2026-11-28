// Background: run mystants pick_sound.py for a template title and store the clip.

import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Pool } from 'pg';
import { buildFriendAwardSoundStorageKey } from '../src/sim/friend_award_sound_key';
import {
  parseUserSoundCatalogId,
  userSoundCatalogId,
} from '../src/sim/friend_award_user_sound_rules';
import { bustCustomAwardCatalog } from './custom_award_catalog_cache';
import type { CustomAwardTemplatesStore } from './custom_award_templates_db';
import { friendAwardSoundConfig } from './friend_award_sound_config';
import { resumePendingUserSoundLabeling } from './friend_award_user_sound_job';
import type { UserSoundPickCandidate } from './friend_award_user_sounds_db';

const inFlight = new Set<number>();

type PendingPick = {
  templates: CustomAwardTemplatesStore;
  templateId: number;
  title: string;
  description: string;
};

const pickQueue: PendingPick[] = [];
let draining = false;

async function drainPickQueue(): Promise<void> {
  if (draining) return;
  draining = true;
  while (pickQueue.length > 0) {
    const job = pickQueue.shift();
    if (!job) break;
    await runTemplateSoundPick(job.templates, job.templateId, job.title, job.description);
  }
  draining = false;
}

export interface PickSoundStdout {
  sound_id?: string;
  file?: string;
}

export function parsePickSoundStdout(stdout: string): PickSoundStdout | null {
  const trimmed = stdout.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed) as PickSoundStdout;
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start === -1 || end <= start) return null;
    try {
      return JSON.parse(trimmed.slice(start, end + 1)) as PickSoundStdout;
    } catch {
      return null;
    }
  }
}

/** Env var the pick script reads for the award description (older scripts ignore it). */
export const PICK_DESCRIPTION_ENV = 'FRIEND_AWARD_DESCRIPTION';
/** Hard stop for one pick. The script budgets itself to under a minute (embedding plus
 *  model, each with its own timeout and a fallback); this only guards a hung process. */
export const PICK_HARD_TIMEOUT_MS = 75_000;
/** Env var listing sound ids other awards already own (comma separated). The script
 *  drops them before the model sees any context, so a taken sound cannot be picked. */
export const PICK_USED_SOUNDS_ENV = 'FRIEND_AWARD_USED_SOUNDS';
/** Env var naming a JSON file that lists the player clips (id, name, labels) the picker
 *  should prefer. Audio never leaves the database; the script only reads these labels. */
export const PICK_USER_SOUNDS_FILE_ENV = 'FRIEND_AWARD_USER_SOUNDS_FILE';

/** The manifest the pick script reads for player clips (written to a private temp dir). */
export function userSoundManifestJson(candidates: readonly UserSoundPickCandidate[]): string {
  return JSON.stringify(
    candidates.map((c) => ({
      id: userSoundCatalogId(c.id),
      name: c.name,
      labels: c.labels,
      says: c.transcript,
    })),
  );
}

function runPickSound(
  scriptPath: string,
  title: string,
  description: string,
  usedSoundIds: readonly string[],
  mystantsDir: string,
  userSoundsFile: string,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('python3', [scriptPath, title], {
      cwd: mystantsDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: PICK_HARD_TIMEOUT_MS,
      env: {
        ...process.env,
        [PICK_DESCRIPTION_ENV]: description,
        [PICK_USED_SOUNDS_ENV]: usedSoundIds.join(','),
        [PICK_USER_SOUNDS_FILE_ENV]: userSoundsFile,
      },
    });
    let out = '';
    let err = '';
    child.stdout?.on('data', (chunk) => {
      out += String(chunk);
    });
    child.stderr?.on('data', (chunk) => {
      err += String(chunk);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(err.trim() || `pick_sound exit ${code}`));
        return;
      }
      resolve(out);
    });
  });
}

async function ensureStorageDir(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
}

async function runTemplateSoundPick(
  templates: CustomAwardTemplatesStore,
  templateId: number,
  title: string,
  description: string,
): Promise<void> {
  const cfg = friendAwardSoundConfig();
  if (!cfg) return;
  if (inFlight.has(templateId)) return;
  inFlight.add(templateId);
  console.info(`[friend_award_sound] template ${templateId}: picking for "${title}"`);
  let manifestDir: string | null = null;
  try {
    await templates.setAlertSoundStatus(templateId, 'pending', null, null);
    const used = await templates.listUsedAlertSoundIds(templateId);
    const userClips = await templates.userSounds.listPickCandidates();
    manifestDir = await fs.mkdtemp(path.join(os.tmpdir(), 'woc-pick-'));
    const manifestPath = path.join(manifestDir, 'user_sounds.json');
    await fs.writeFile(manifestPath, userSoundManifestJson(userClips), { mode: 0o600 });
    const stdout = await runPickSound(
      cfg.pickScriptPath,
      title,
      description,
      used,
      cfg.mystantsDir,
      manifestPath,
    );
    const parsed = parsePickSoundStdout(stdout);
    const catalogId = typeof parsed?.sound_id === 'string' ? parsed.sound_id : '';
    const relFile = typeof parsed?.file === 'string' ? parsed.file : '';
    const userClipId = parseUserSoundCatalogId(catalogId);
    if (!catalogId || (userClipId === null && !relFile)) {
      await templates.setAlertSoundStatus(templateId, 'failed', null, null);
      console.error(`[friend_award_sound] template ${templateId}: invalid pick output`);
      return;
    }
    if (used.includes(catalogId)) {
      // An older script that ignores the used list: never store a duplicate.
      await templates.setAlertSoundStatus(templateId, 'failed', null, null);
      console.error(`[friend_award_sound] template ${templateId}: "${catalogId}" already used`);
      return;
    }
    const storageKey = buildFriendAwardSoundStorageKey(templateId, catalogId);
    if (!storageKey) {
      await templates.setAlertSoundStatus(templateId, 'failed', null, null);
      return;
    }
    await ensureStorageDir(cfg.storageDir);
    const destPath = path.join(cfg.storageDir, storageKey);
    if (userClipId !== null) {
      // A player clip lives in the database: only one the picker was offered, and it
      // is copied out so the award keeps its sound even if the player deletes the clip.
      const mp3 = userClips.some((c) => c.id === userClipId)
        ? await templates.userSounds.getAudio(userClipId)
        : null;
      if (!mp3) {
        await templates.setAlertSoundStatus(templateId, 'failed', null, null);
        console.error(`[friend_award_sound] template ${templateId}: clip ${catalogId} unavailable`);
        return;
      }
      await fs.writeFile(destPath, mp3);
    } else {
      const sourcePath = path.isAbsolute(relFile) ? relFile : path.join(cfg.mystantsDir, relFile);
      await fs.copyFile(sourcePath, destPath);
    }
    await templates.setAlertSoundStatus(templateId, 'ready', catalogId, storageKey);
    console.info(`[friend_award_sound] template ${templateId}: ready as ${storageKey}`);
  } catch (e) {
    console.error(`[friend_award_sound] template ${templateId}:`, e);
    try {
      await templates.setAlertSoundStatus(templateId, 'failed', null, null);
    } catch {
      /* best effort */
    }
  } finally {
    // Whatever the outcome, the cached catalog still reports the old state for its
    // whole TTL; drop it so the next read (and the website poll) sees ready/failed.
    bustCustomAwardCatalog();
    inFlight.delete(templateId);
    if (manifestDir) await fs.rm(manifestDir, { recursive: true, force: true });
  }
}

export function enqueueTemplateSoundPick(
  templates: CustomAwardTemplatesStore,
  templateId: number,
  title: string,
  description = '',
): void {
  if (!friendAwardSoundConfig()) {
    console.warn(
      `[friend_award_sound] pick skipped for template ${templateId} (disabled or mystants missing)`,
    );
    return;
  }
  if (inFlight.has(templateId)) return;
  pickQueue.push({ templates, templateId, title, description });
  void drainPickQueue();
}

/** Re-queue picks left pending when sound picking was off at template create. */
export async function resumePendingFriendAwardSoundPicks(
  getPool: () => Pool,
  realm: string,
  templates: CustomAwardTemplatesStore,
): Promise<void> {
  // Player clips whose labelling a restart interrupted (independent of template picks).
  await resumePendingUserSoundLabeling(templates.userSounds).catch((e) =>
    console.error('[friend_award_user_sound] resume failed:', e),
  );
  if (!friendAwardSoundConfig()) return;
  const { rows } = await getPool().query(
    `SELECT id, title, description FROM custom_award_templates
     WHERE realm = $1 AND alert_sound_status IN ('pending', 'failed')
     ORDER BY id DESC
     LIMIT 40`,
    [realm],
  );
  if (rows.length === 0) return;
  console.info(`[friend_award_sound] resuming ${rows.length} pending template pick(s)`);
  for (const row of rows) {
    const id = Number(row.id);
    const title = String(row.title ?? '');
    const description = String(row.description ?? '');
    if (Number.isInteger(id) && id > 0 && title) {
      enqueueTemplateSoundPick(templates, id, title, description);
    }
  }
}
