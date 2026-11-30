#!/usr/bin/env node
// Undo one issued friend award (private realm). Soft-revokes for the recipient,
// frees the template earn slot, and renames title_key so the giver may issue
// the same title to that character again.
//
// Interactive (default when run in a terminal with no args):
//   npm run admin:revoke-award
//
// Non-interactive:
//   npx tsx scripts/revoke_custom_award.ts --award <id>
//   npx tsx scripts/revoke_custom_award.ts --recipient "Bob" --title "Hero"
//   npx tsx scripts/revoke_custom_award.ts --recipient "Bob"   # name only, then pick
//   npx tsx scripts/revoke_custom_award.ts --award 12 --dry-run
//
// Uses DATABASE_URL and REALM_NAME (same as the game server). For local dev, copy
// .env.example to .env first.

import pg from 'pg';
import {
  adminRevokeCustomAward,
  FIND_ACTIVE_AWARD_BY_RECIPIENT_TITLE_SQL,
} from '../server/custom_award_admin_revoke';
import { resolveRealm } from '../server/realm';
import { pickAwardIdInteractive } from './revoke_custom_award_interactive';

try {
  process.loadEnvFile?.();
} catch {
  // optional .env
}

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const awardFlag = args.indexOf('--award');
const recipientFlag = args.indexOf('--recipient');
const titleFlag = args.indexOf('--title');

const awardArg = awardFlag >= 0 ? args[awardFlag + 1] : null;
const recipient = recipientFlag >= 0 ? args[recipientFlag + 1] : null;
const title = titleFlag >= 0 ? args[titleFlag + 1] : null;

const byAwardId = Boolean(awardArg);
const byRecipientTitle = Boolean(recipient && title);
const interactive =
  !byAwardId && !byRecipientTitle && (process.stdin.isTTY || Boolean(recipient && !title));

if (title && !recipient) {
  console.error('--title requires --recipient');
  process.exit(1);
}

if (awardArg && (recipient || title)) {
  console.error('use either --award or --recipient/--title, not both');
  process.exit(1);
}

if (!interactive && !byAwardId && !byRecipientTitle) {
  console.error(
    'usage: npm run admin:revoke-award\n' +
      '       npx tsx scripts/revoke_custom_award.ts --award <id>\n' +
      '       npx tsx scripts/revoke_custom_award.ts --recipient <name> --title <title> [--dry-run]',
  );
  process.exit(1);
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('DATABASE_URL is required.');
  process.exit(1);
}

const realm = resolveRealm(process.env.REALM_NAME);
const pool = new pg.Pool({ connectionString });

async function main(): Promise<void> {
  let awardId: number;
  if (byAwardId) {
    awardId = Number(awardArg);
    if (!Number.isFinite(awardId) || awardId <= 0) {
      console.error('invalid --award id');
      process.exit(1);
    }
  } else if (byRecipientTitle) {
    const { rows } = await pool.query(FIND_ACTIVE_AWARD_BY_RECIPIENT_TITLE_SQL, [
      realm,
      recipient,
      title,
    ]);
    if (rows.length === 0) {
      console.error('no active award matched that recipient and title on this realm');
      process.exit(1);
    }
    if (rows.length > 1) {
      console.error('multiple awards matched; disambiguate with --award:');
      for (const row of rows) {
        console.error(`  id=${row.id} ${row.recipient_name}: ${row.title}`);
      }
      process.exit(1);
    }
    awardId = Number(rows[0].id);
  } else {
    const picked = await pickAwardIdInteractive(pool, realm, {
      prefilledRecipient: recipient ?? undefined,
    });
    if (!picked) {
      process.exit(1);
    }
    awardId = picked.awardId;
  }

  if (dryRun) {
    const peek = await pool.query(
      `SELECT id, title, rejected FROM custom_awards WHERE id = $1 AND realm = $2`,
      [awardId, realm],
    );
    console.log(JSON.stringify({ realm, awardId, row: peek.rows[0] ?? null }, null, 2));
    return;
  }

  const row = await adminRevokeCustomAward(() => pool, realm, awardId);
  if (!row) {
    console.error('award not found, already rejected, or wrong realm');
    process.exit(1);
  }
  console.log(
    JSON.stringify(
      {
        ok: true,
        realm,
        revoked: row,
      },
      null,
      2,
    ),
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => pool.end());
