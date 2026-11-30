import type { Pool } from 'pg';
import { normalizeAccountAliasInput } from '../src/sim/account_public_label';

export const ACCOUNT_ALIAS_COLUMN_SQL = `
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS alias TEXT;`;

export const ACCOUNTS_ALIAS_UNIQUE_INDEX_SQL = `
CREATE UNIQUE INDEX IF NOT EXISTS accounts_alias_lower
  ON accounts (lower(trim(alias)))
  WHERE alias IS NOT NULL AND trim(alias) <> '';`;

export const ACCOUNT_ALIAS_TAKEN_SQL = `
SELECT 1 FROM accounts
WHERE id <> $1
  AND (
    lower(username) = lower($2)
    OR (
      alias IS NOT NULL
      AND trim(alias) <> ''
      AND lower(trim(alias)) = lower($2)
    )
  )
LIMIT 1`;

export const UPDATE_ACCOUNT_ALIAS_SQL = `
UPDATE accounts
SET alias = $2
WHERE id = $1
RETURNING id`;

export const LIST_REALM_ACCOUNT_ALIASES_SQL = `
SELECT DISTINCT ON (a.id)
  COALESCE(NULLIF(trim(a.alias), ''), a.username) AS label
FROM characters c
JOIN accounts a ON a.id = c.account_id
WHERE c.realm = $1 AND c.account_id <> $2
ORDER BY a.id, lower(COALESCE(NULLIF(trim(a.alias), ''), a.username))`;

export type SetAccountAliasResult = 'ok' | 'taken';

export async function isAccountAliasTaken(
  pool: Pool,
  accountId: number,
  candidate: string,
): Promise<boolean> {
  const normalized = normalizeAccountAliasInput(candidate);
  if (!normalized) return false;
  const { rows } = await pool.query(ACCOUNT_ALIAS_TAKEN_SQL, [accountId, normalized]);
  return rows.length > 0;
}

export async function setAccountAlias(
  pool: Pool,
  accountId: number,
  rawAlias: string,
): Promise<SetAccountAliasResult> {
  const normalized = normalizeAccountAliasInput(rawAlias);
  const next = normalized || null;
  if (next) {
    const taken = await isAccountAliasTaken(pool, accountId, next);
    if (taken) return 'taken';
  }
  await pool.query(UPDATE_ACCOUNT_ALIAS_SQL, [accountId, next]);
  return 'ok';
}

export async function listRealmAccountAliasLabels(
  pool: Pool,
  realm: string,
  excludeAccountId: number,
): Promise<string[]> {
  const { rows } = await pool.query(LIST_REALM_ACCOUNT_ALIASES_SQL, [realm, excludeAccountId]);
  return rows
    .map((r) => String(r.label ?? '').trim())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}