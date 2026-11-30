// Realm account labels for the custom-award issue picker (everyone but the giver).

import type { Pool } from 'pg';
import { listRealmAccountAliasLabels } from './account_alias_db';

export const LIST_CUSTOM_AWARD_RECIPIENT_NAMES_SQL = `
SELECT c.name
FROM characters g
JOIN characters c ON c.realm = g.realm AND c.account_id <> g.account_id
WHERE g.id = $1
ORDER BY lower(c.name)
LIMIT 500`;

export const LIST_CUSTOM_AWARD_RECIPIENT_NAMES_FOR_ACCOUNT_SQL = `
SELECT c.name
FROM characters c
WHERE c.realm = $1 AND c.account_id <> $2
ORDER BY lower(c.name)
LIMIT 500`;

export async function listCustomAwardRecipientNames(
  pool: Pool,
  realm: string,
  giverCharacterId: number,
): Promise<string[]> {
  const { rows } = await pool.query(
    'SELECT account_id FROM characters WHERE id = $1',
    [giverCharacterId],
  );
  const accountId = rows[0]?.account_id;
  if (accountId === undefined) return [];
  return listRealmAccountAliasLabels(pool, realm, Number(accountId));
}

export async function listCustomAwardRecipientNamesForAccount(
  pool: Pool,
  realm: string,
  giverAccountId: number,
): Promise<string[]> {
  return listRealmAccountAliasLabels(pool, realm, giverAccountId);
}