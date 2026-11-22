// Realm character names for the custom-award issue picker (everyone but the giver).

import type { Pool } from 'pg';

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
  _realm: string,
  giverCharacterId: number,
): Promise<string[]> {
  const { rows } = await pool.query(LIST_CUSTOM_AWARD_RECIPIENT_NAMES_SQL, [giverCharacterId]);
  return rows.map((r) => String(r.name));
}

export async function listCustomAwardRecipientNamesForAccount(
  pool: Pool,
  realm: string,
  giverAccountId: number,
): Promise<string[]> {
  const { rows } = await pool.query(LIST_CUSTOM_AWARD_RECIPIENT_NAMES_FOR_ACCOUNT_SQL, [
    realm,
    giverAccountId,
  ]);
  return rows.map((r) => String(r.name));
}