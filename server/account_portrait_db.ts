import type { Pool } from 'pg';

export const ACCOUNT_PORTRAITS_SCHEMA = `
CREATE TABLE IF NOT EXISTS account_portraits (
  account_id INT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  png BYTEA NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
`;

const UPSERT_PORTRAIT_SQL = `
INSERT INTO account_portraits (account_id, png, updated_at)
VALUES ($1, $2, now())
ON CONFLICT (account_id) DO UPDATE SET png = EXCLUDED.png, updated_at = now()
RETURNING extract(epoch from updated_at) * 1000 AS updated_ms`;

const GET_PORTRAIT_SQL = `
SELECT png, extract(epoch from updated_at) * 1000 AS updated_ms
FROM account_portraits WHERE account_id = $1`;

const GET_PORTRAIT_VERSION_SQL = `
SELECT extract(epoch from updated_at) * 1000 AS updated_ms
FROM account_portraits WHERE account_id = $1`;

export async function upsertAccountPortrait(
  pool: Pool,
  accountId: number,
  png: Buffer,
): Promise<number> {
  const { rows } = await pool.query(UPSERT_PORTRAIT_SQL, [accountId, png]);
  return Number(rows[0]?.updated_ms ?? Date.now());
}

export async function getAccountPortraitBytes(
  pool: Pool,
  accountId: number,
): Promise<{ png: Buffer; updatedMs: number } | null> {
  const { rows } = await pool.query(GET_PORTRAIT_SQL, [accountId]);
  const row = rows[0];
  if (!row?.png) return null;
  return {
    png: row.png as Buffer,
    updatedMs: Number(row.updated_ms ?? 0),
  };
}

export async function getAccountPortraitVersion(pool: Pool, accountId: number): Promise<number | null> {
  const { rows } = await pool.query(GET_PORTRAIT_VERSION_SQL, [accountId]);
  if (!rows[0]) return null;
  return Number(rows[0].updated_ms ?? 0);
}