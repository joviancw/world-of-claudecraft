import fs from 'node:fs';
import path from 'node:path';
import { privateRealmRules } from './private_realm_config';

export interface FriendAwardSoundConfig {
  enabled: boolean;
  mystantsDir: string;
  storageDir: string;
  pickScriptPath: string;
}

const DEFAULT_MYSTANTS_DIR = path.join(process.cwd(), 'mystants_sounds');
const DEFAULT_STORAGE_DIR = path.join(process.cwd(), 'data', 'friend_award_sounds');

function explicitDisabled(): boolean {
  return String(process.env.FRIEND_AWARD_SOUNDS_ENABLED ?? '').trim() === '0';
}

/** Pick job enabled: env=1, or private realm with mystants_sounds present (local dev). */
function pickJobWanted(): boolean {
  if (explicitDisabled()) return false;
  if (String(process.env.FRIEND_AWARD_SOUNDS_ENABLED ?? '').trim() === '1') return true;
  const rules = privateRealmRules();
  if (rules?.achievements.customAwardsEnabled !== true) return false;
  return fs.existsSync(path.join(DEFAULT_MYSTANTS_DIR, 'pick_sound.py'));
}

export function friendAwardSoundStorageDir(): string {
  const explicit = String(process.env.FRIEND_AWARD_SOUNDS_STORAGE_DIR ?? '').trim();
  return explicit || DEFAULT_STORAGE_DIR;
}

function resolveMystantsDir(): string | null {
  const explicit = String(process.env.MYSTANTS_SOUNDS_DIR ?? '').trim();
  const mystantsDir = explicit || DEFAULT_MYSTANTS_DIR;
  const pickScriptPath = path.join(mystantsDir, 'pick_sound.py');
  if (!fs.existsSync(pickScriptPath)) return null;
  return mystantsDir;
}

/** Config for background pick + copy; null when picking is off or mystants is missing. */
export function friendAwardSoundConfig(): FriendAwardSoundConfig | null {
  if (!pickJobWanted()) return null;
  const mystantsDir = resolveMystantsDir();
  if (!mystantsDir) return null;
  const storageDir = friendAwardSoundStorageDir();
  return {
    enabled: true,
    mystantsDir,
    storageDir,
    pickScriptPath: path.join(mystantsDir, 'pick_sound.py'),
  };
}

export interface FriendAwardClipLabelerConfig {
  mystantsDir: string;
  python: string;
  scriptPath: string;
}

/** Local CLAP labeler for player clips (mystants_sounds/tag_clip.py in its venv); null when absent. */
export function friendAwardClipLabelerConfig(): FriendAwardClipLabelerConfig | null {
  if (explicitDisabled()) return null;
  const mystantsDir = resolveMystantsDir();
  if (!mystantsDir) return null;
  const scriptPath = path.join(mystantsDir, 'tag_clip.py');
  const explicitPython = String(process.env.FRIEND_AWARD_CLAP_PYTHON ?? '').trim();
  const python = explicitPython || path.join(mystantsDir, '.clap-venv', 'bin', 'python');
  if (!fs.existsSync(scriptPath) || !fs.existsSync(python)) return null;
  return { mystantsDir, python, scriptPath };
}
