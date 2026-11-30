import { stdin as input, stdout as output } from 'node:process';
import readline from 'node:readline/promises';
import type pg from 'pg';
import { LIST_ACTIVE_AWARDS_BY_RECIPIENT_SQL } from '../server/custom_award_admin_revoke';

export interface ActiveAwardListRow {
  id: number;
  title: string;
  recipientName: string;
  giverName: string | null;
}

function rowFromDb(row: Record<string, unknown>): ActiveAwardListRow {
  return {
    id: Number(row.id),
    title: String(row.title),
    recipientName: String(row.recipient_name),
    giverName:
      row.giver_name === null || row.giver_name === undefined ? null : String(row.giver_name),
  };
}

export async function listActiveAwardsForRecipient(
  pool: pg.Pool,
  realm: string,
  recipientName: string,
): Promise<ActiveAwardListRow[]> {
  const { rows } = await pool.query(LIST_ACTIVE_AWARDS_BY_RECIPIENT_SQL, [realm, recipientName]);
  return rows.map((r) => rowFromDb(r as Record<string, unknown>));
}

export function formatAwardMenuLine(indexOneBased: number, row: ActiveAwardListRow): string {
  const from = row.giverName ? ` (from ${row.giverName})` : '';
  return `  ${indexOneBased}. [id=${row.id}] ${row.title}${from}`;
}

/** Prompt for recipient name, then pick one active grant. Returns null if the user cancels. */
export async function pickAwardIdInteractive(
  pool: pg.Pool,
  realm: string,
  opts: { prefilledRecipient?: string } = {},
): Promise<{ awardId: number; recipientName: string; title: string } | null> {
  const rl = readline.createInterface({ input, output });
  try {
    let recipient = opts.prefilledRecipient?.trim() ?? '';
    if (!recipient) {
      recipient = (await rl.question('Recipient character name: ')).trim();
    } else {
      console.log(`Recipient character name: ${recipient}`);
    }
    if (!recipient) {
      console.error('character name is required');
      return null;
    }

    const rows = await listActiveAwardsForRecipient(pool, realm, recipient);
    if (rows.length === 0) {
      console.error(`no active awards for "${recipient}" on realm "${realm}"`);
      return null;
    }

    console.log('\nActive awards:');
    for (let i = 0; i < rows.length; i++) {
      console.log(formatAwardMenuLine(i + 1, rows[i]));
    }

    const pickRaw = (await rl.question(`\nSelect award (1-${rows.length}), or q to quit: `)).trim();
    if (pickRaw.toLowerCase() === 'q' || pickRaw === '') {
      return null;
    }

    const pick = Number(pickRaw);
    if (!Number.isInteger(pick) || pick < 1 || pick > rows.length) {
      console.error('invalid selection');
      return null;
    }

    const chosen = rows[pick - 1];
    const confirm = (
      await rl.question(`Revoke "${chosen.title}" from ${chosen.recipientName}? [y/N] `)
    )
      .trim()
      .toLowerCase();
    if (confirm !== 'y' && confirm !== 'yes') {
      console.error('cancelled');
      return null;
    }

    return { awardId: chosen.id, recipientName: chosen.recipientName, title: chosen.title };
  } finally {
    rl.close();
  }
}
