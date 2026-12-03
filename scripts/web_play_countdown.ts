#!/usr/bin/env node
// Start the website play/download unlock countdown (requires WEB_PLAY_GATE=1 on
// the game server). Writes unlock_at_ms to world_state; GET /api/status reads it.
//
// Interactive (default when run in a terminal with no args):
//   npm run admin:web-play-countdown
//
// Non-interactive:
//   npm run admin:web-play-countdown -- --seconds 600
//   npm run admin:web-play-countdown -- 900
//   npm run admin:web-play-reset
//
// Uses DATABASE_URL and REALM_NAME (same as the game server). For local dev, copy
// .env.example to .env first.

import { stdin as input, stdout as output } from 'node:process';
import readline from 'node:readline/promises';
import pg from 'pg';
import { resolveRealm } from '../server/realm';
import {
  adminClearWebPlayLaunchCountdown,
  adminStartWebPlayCountdown,
} from '../server/web_play_launch_db';
import {
  WEB_PLAY_COUNTDOWN_MAX_SECONDS,
  WEB_PLAY_COUNTDOWN_MIN_SECONDS,
} from '../server/web_play_launch';

try {
  process.loadEnvFile?.();
} catch {
  // optional .env
}

const args = process.argv.slice(2);
const secondsFlag = args.indexOf('--seconds');
const dryRun = args.includes('--dry-run');

let secondsArg: string | null = null;
if (secondsFlag >= 0) {
  secondsArg = args[secondsFlag + 1] ?? null;
} else {
  const positional = args.find((a) => !a.startsWith('--'));
  if (positional) secondsArg = positional;
}

const reset = args.includes('--reset');
const interactive = !reset && !secondsArg && process.stdin.isTTY;

function parseSeconds(raw: string): number | null {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n)) return null;
  if (n < WEB_PLAY_COUNTDOWN_MIN_SECONDS || n > WEB_PLAY_COUNTDOWN_MAX_SECONDS) return null;
  return n;
}

function formatUnlockAt(unlockAtMs: number): string {
  return new Date(unlockAtMs).toISOString();
}

async function promptSeconds(): Promise<number | null> {
  const rl = readline.createInterface({ input, output });
  try {
    console.log('Website play launch countdown');
    console.log(`  min ${WEB_PLAY_COUNTDOWN_MIN_SECONDS}s, max ${WEB_PLAY_COUNTDOWN_MAX_SECONDS}s`);
    console.log('  presets: 10m = 600, 15m = 900, 30m = 1800');
    const raw = (await rl.question('\nCountdown duration in seconds: ')).trim();
    if (!raw || raw.toLowerCase() === 'q') return null;
    const parsed = parseSeconds(raw);
    if (parsed === null) {
      console.error('invalid duration');
      return null;
    }
    const ok = (
      await rl.question(`Start ${parsed}s countdown (${Math.ceil(parsed / 60)} min)? [y/N] `)
    ).trim();
    if (ok.toLowerCase() !== 'y' && ok.toLowerCase() !== 'yes') return null;
    return parsed;
  } finally {
    rl.close();
  }
}

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error('DATABASE_URL is required.');
    process.exit(1);
  }
  const realm = resolveRealm(process.env.REALM_NAME);

  if (reset) {
    if (dryRun) {
      console.log(JSON.stringify({ realm, reset: true, dry_run: true }, null, 2));
      return;
    }
    await adminClearWebPlayLaunchCountdown(realm);
    console.log(`countdown cleared for realm ${realm} (awards-only until you start a new one)`);
    return;
  }

  let durationSeconds: number | null = null;
  if (secondsArg) {
    durationSeconds = parseSeconds(secondsArg);
    if (durationSeconds === null) {
      console.error(
        `invalid --seconds (use ${WEB_PLAY_COUNTDOWN_MIN_SECONDS}..${WEB_PLAY_COUNTDOWN_MAX_SECONDS})`,
      );
      process.exit(1);
    }
  } else if (interactive) {
    durationSeconds = await promptSeconds();
    if (durationSeconds === null) process.exit(1);
  } else {
    console.error(
      'usage: npm run admin:web-play-countdown\n' +
        '       npm run admin:web-play-countdown -- --seconds <seconds>\n' +
        '       npm run admin:web-play-countdown -- <seconds> [--dry-run]\n' +
        '       npm run admin:web-play-reset',
    );
    process.exit(1);
  }

  if (process.env.WEB_PLAY_GATE !== '1') {
    console.warn(
      'warning: WEB_PLAY_GATE is not 1 in this shell; the game server must also have WEB_PLAY_GATE=1 or /api/status will omit web_play.',
    );
  }

  if (dryRun) {
    console.log(JSON.stringify({ realm, duration_seconds: durationSeconds, dry_run: true }, null, 2));
    return;
  }

  const pool = new pg.Pool({ connectionString });
  try {
    const status = await adminStartWebPlayCountdown(pool, realm, durationSeconds);
    if (!status.started) {
      console.error('countdown already active', status);
      process.exit(1);
    }
    const unlockAtMs = status.unlock_at_ms;
    console.log('countdown started');
    if (typeof unlockAtMs === 'number') {
      console.log(`  realm:        ${realm}`);
      console.log(`  unlock_at_ms: ${unlockAtMs}`);
      console.log(`  unlock_at:    ${formatUnlockAt(unlockAtMs)}`);
      console.log(`  duration_s:   ${durationSeconds}`);
      console.log(
        '  note: running game servers pick this up on the next GET /api/status (no HTTP operator call needed).',
      );
    }
  } finally {
    await pool.end();
  }
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});