// Award templates a giver character authors in the Book of Deeds, then issues
// to other players (server/custom_award_grant.ts).

import type { Pool } from 'pg';

export const CUSTOM_AWARD_TEMPLATES_SCHEMA = `
CREATE TABLE IF NOT EXISTS custom_award_templates (
  id BIGSERIAL PRIMARY KEY,
  realm TEXT NOT NULL,
  owner_character_id INT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  title_key TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  is_public BOOLEAN NOT NULL DEFAULT false,
  max_grants INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS custom_award_templates_owner_title
  ON custom_award_templates (owner_character_id, title_key);
CREATE INDEX IF NOT EXISTS custom_award_templates_owner_time
  ON custom_award_templates (owner_character_id, created_at DESC);
`;

// Partial catalog index lives only in CUSTOM_AWARD_TEMPLATES_SCHEMA_MIGRATION: on an
// existing DB the base SCHEMA runs CREATE TABLE IF NOT EXISTS (skipped) then would
// reference is_public before the migration adds that column.

/** Fresh installs and existing DBs: idempotent column backfill. */
export const CUSTOM_AWARD_TEMPLATES_SCHEMA_MIGRATION = `
ALTER TABLE custom_award_templates ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE custom_award_templates ADD COLUMN IF NOT EXISTS max_grants INT;
CREATE INDEX IF NOT EXISTS custom_award_templates_realm_public
  ON custom_award_templates (realm, created_at DESC)
  WHERE is_public;
ALTER TABLE custom_award_templates ADD COLUMN IF NOT EXISTS owner_account_id INT;
UPDATE custom_award_templates t
SET owner_account_id = c.account_id
FROM characters c
WHERE c.id = t.owner_character_id AND t.owner_account_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS custom_award_templates_account_title
  ON custom_award_templates (owner_account_id, title_key)
  WHERE owner_account_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS custom_award_templates_account_time
  ON custom_award_templates (owner_account_id, created_at DESC)
  WHERE owner_account_id IS NOT NULL;
`;

const GRANTS_USED_SUBQUERY = `(
  SELECT count(*)::int FROM custom_awards a
  WHERE a.template_id = custom_award_templates.id AND NOT a.rejected
)`;

export const LIST_CUSTOM_AWARD_TEMPLATES_SQL = `
SELECT id, title, description, is_public, max_grants,
       ${GRANTS_USED_SUBQUERY} AS grants_used,
       created_at
FROM custom_award_templates
WHERE owner_character_id = $1
ORDER BY created_at DESC, id DESC
LIMIT 100`;

export const LIST_CUSTOM_AWARD_TEMPLATES_FOR_ACCOUNT_SQL = `
SELECT id, title, description, is_public, max_grants,
       ${GRANTS_USED_SUBQUERY} AS grants_used,
       created_at
FROM custom_award_templates
WHERE owner_account_id = $1 AND realm = $2
ORDER BY created_at DESC, id DESC
LIMIT 100`;

export const LIST_CUSTOM_AWARD_CATALOG_SQL = `
SELECT t.id, t.title, t.description, t.max_grants, t.created_at,
       (SELECT count(*)::int FROM custom_awards a WHERE a.template_id = t.id AND NOT a.rejected) AS grants_used,
       c.name AS author_name
FROM custom_award_templates t
JOIN characters c ON c.id = t.owner_character_id
WHERE t.realm = $1 AND t.is_public
ORDER BY t.created_at DESC, t.id DESC
LIMIT $2 OFFSET $3`;

export const INSERT_CUSTOM_AWARD_TEMPLATE_SQL = `
WITH acct AS (
  SELECT account_id FROM characters WHERE id = $1 AND realm = $2 LIMIT 1
),
owned AS (
  SELECT count(*)::int AS n FROM custom_award_templates
  WHERE owner_account_id = (SELECT account_id FROM acct)
)
INSERT INTO custom_award_templates
  (realm, owner_character_id, owner_account_id, title, title_key, description, is_public, max_grants)
SELECT $2, $1, acct.account_id, $3, $4, $5, $6, $7 FROM acct, owned
WHERE owned.n < $8
ON CONFLICT (owner_account_id, title_key) WHERE owner_account_id IS NOT NULL DO NOTHING
RETURNING id`;

export const DELETE_CUSTOM_AWARD_TEMPLATE_SQL = `
DELETE FROM custom_award_templates WHERE id = $1 AND owner_account_id = $2 RETURNING id`;

export const GET_CUSTOM_AWARD_TEMPLATE_SQL = `
SELECT id, title, title_key, description, is_public, max_grants,
       (SELECT count(*)::int FROM custom_awards a WHERE a.template_id = custom_award_templates.id AND NOT a.rejected) AS grants_used
FROM custom_award_templates
WHERE id = $1 AND owner_account_id = $2`;

export const PATCH_CUSTOM_AWARD_TEMPLATE_SQL = `
UPDATE custom_award_templates
SET is_public = COALESCE($3::boolean, is_public),
    max_grants = CASE WHEN $5::boolean THEN $4::int ELSE max_grants END
WHERE id = $1 AND owner_account_id = $2
  AND (
    NOT $5::boolean
    OR $4::int IS NULL
    OR (SELECT count(*)::int FROM custom_awards a WHERE a.template_id = $1 AND NOT a.rejected) <= $4::int
    OR $4::int <= 0
  )
RETURNING id`;

export const PATCH_CUSTOM_AWARD_TEMPLATE_TEXT_SQL = `
UPDATE custom_award_templates
SET title = COALESCE($3::text, title),
    title_key = CASE WHEN $3::text IS NOT NULL THEN lower($3::text) ELSE title_key END,
    description = COALESCE($4::text, description)
WHERE id = $1 AND owner_account_id = $2
  AND (
    $3::text IS NULL
    OR (SELECT count(*)::int FROM custom_awards a WHERE a.template_id = $1 AND NOT a.rejected) = 0
  )
  AND (
    $3::text IS NULL
    OR NOT EXISTS (
      SELECT 1 FROM custom_award_templates o
      WHERE o.owner_account_id = $2 AND o.title_key = lower($3::text) AND o.id <> $1
    )
  )
RETURNING id`;

export type CustomAwardTemplatePatchResult =
  | 'ok'
  | 'not_found'
  | 'cap_too_low'
  | 'locked'
  | 'duplicate';

export interface CustomAwardTemplateRow {
  id: number;
  title: string;
  description: string;
  isPublic: boolean;
  maxGrants: number | null;
  grantsUsed: number;
  createdAt: number;
}

export interface CustomAwardCatalogRow {
  id: number;
  title: string;
  description: string;
  authorName: string;
  maxGrants: number | null;
  grantsUsed: number;
  createdAt: number;
}

export interface CustomAwardTemplateRecord {
  id: number;
  title: string;
  titleKey: string;
  description: string;
  isPublic: boolean;
  maxGrants: number | null;
  grantsUsed: number;
}

export interface CustomAwardTemplatesStore {
  listFor(ownerCharacterId: number): Promise<CustomAwardTemplateRow[]>;
  listForAccount(accountId: number): Promise<CustomAwardTemplateRow[]>;
  listCatalog(limit: number, offset: number): Promise<CustomAwardCatalogRow[]>;
  create(
    ownerCharacterId: number,
    title: string,
    titleKey: string,
    description: string,
    isPublic: boolean,
    maxGrants: number | null,
    maxPerOwner: number,
  ): Promise<'ok' | 'duplicate' | 'capped'>;
  patch(
    ownerAccountId: number,
    templateId: number,
    fields: {
      isPublic?: boolean | null;
      maxGrants?: number | null;
      title?: string;
      description?: string;
    },
  ): Promise<CustomAwardTemplatePatchResult>;
  delete(ownerAccountId: number, templateId: number): Promise<boolean>;
  get(ownerAccountId: number, templateId: number): Promise<CustomAwardTemplateRecord | null>;
}

function rowToTemplate(r: Record<string, unknown>): CustomAwardTemplateRow {
  const maxRaw = r.max_grants;
  const maxGrants =
    maxRaw === null || maxRaw === undefined
      ? null
      : Number(maxRaw) > 0
        ? Number(maxRaw)
        : null;
  return {
    id: Number(r.id),
    title: String(r.title),
    description: String(r.description),
    isPublic: r.is_public === true,
    maxGrants,
    grantsUsed: Number(r.grants_used ?? 0),
    createdAt: new Date(r.created_at as string).getTime(),
  };
}

export function customAwardTemplatesStore(getPool: () => Pool, realm: string): CustomAwardTemplatesStore {
  return {
    async listFor(ownerCharacterId) {
      const { rows } = await getPool().query(LIST_CUSTOM_AWARD_TEMPLATES_SQL, [ownerCharacterId]);
      return rows.map((r) => rowToTemplate(r));
    },
    async listForAccount(accountId) {
      const { rows } = await getPool().query(LIST_CUSTOM_AWARD_TEMPLATES_FOR_ACCOUNT_SQL, [
        accountId,
        realm,
      ]);
      return rows.map((r) => rowToTemplate(r));
    },
    async listCatalog(limit, offset) {
      const lim = Math.max(1, Math.min(limit, 200));
      const off = Math.max(0, offset);
      const { rows } = await getPool().query(LIST_CUSTOM_AWARD_CATALOG_SQL, [realm, lim, off]);
      return rows.map((r) => {
        const maxRaw = r.max_grants;
        const maxGrants =
          maxRaw === null || maxRaw === undefined
            ? null
            : Number(maxRaw) > 0
              ? Number(maxRaw)
              : null;
        return {
          id: Number(r.id),
          title: String(r.title),
          description: String(r.description),
          authorName: String(r.author_name ?? ''),
          maxGrants,
          grantsUsed: Number(r.grants_used ?? 0),
          createdAt: new Date(r.created_at as string).getTime(),
        };
      });
    },
    async create(ownerCharacterId, title, titleKey, description, isPublic, maxGrants, maxPerOwner) {
      const { rows } = await getPool().query(INSERT_CUSTOM_AWARD_TEMPLATE_SQL, [
        ownerCharacterId,
        realm,
        title,
        titleKey,
        description,
        isPublic,
        maxGrants,
        maxPerOwner,
      ]);
      if (rows[0]) return 'ok';
      const dup = await getPool().query(
        `SELECT 1 FROM custom_award_templates t
         WHERE t.owner_account_id = (SELECT account_id FROM characters WHERE id = $1)
           AND t.title_key = $2 LIMIT 1`,
        [ownerCharacterId, titleKey],
      );
      return dup.rows[0] ? 'duplicate' : 'capped';
    },
    async patch(ownerAccountId, templateId, fields) {
      const title = fields.title;
      const description = fields.description;
      if (title !== undefined || description !== undefined) {
        const { rows: textRows } = await getPool().query(PATCH_CUSTOM_AWARD_TEMPLATE_TEXT_SQL, [
          templateId,
          ownerAccountId,
          title ?? null,
          description ?? null,
        ]);
        if (!textRows[0]) {
          const row = await this.get(ownerAccountId, templateId);
          if (!row) return 'not_found';
          if (title !== undefined && row.grantsUsed > 0) return 'locked';
          const dup = await getPool().query(
            `SELECT 1 FROM custom_award_templates WHERE owner_account_id = $1 AND title_key = $2 AND id <> $3`,
            [ownerAccountId, (title ?? row.title).toLowerCase(), templateId],
          );
          return dup.rows[0] ? 'duplicate' : 'not_found';
        }
      }
      const isPublic = fields.isPublic === undefined ? null : fields.isPublic;
      const touchMax = fields.maxGrants !== undefined;
      const maxVal = fields.maxGrants === undefined ? null : fields.maxGrants;
      if (isPublic !== null || touchMax) {
        const { rows } = await getPool().query(PATCH_CUSTOM_AWARD_TEMPLATE_SQL, [
          templateId,
          ownerAccountId,
          isPublic,
          maxVal,
          touchMax,
        ]);
        if (!rows[0]) {
          const exists = await getPool().query(
            `SELECT 1 FROM custom_award_templates WHERE id = $1 AND owner_account_id = $2`,
            [templateId, ownerAccountId],
          );
          return exists.rows[0] ? 'cap_too_low' : 'not_found';
        }
      }
      return 'ok';
    },
    async delete(ownerAccountId, templateId) {
      const res = await getPool().query(DELETE_CUSTOM_AWARD_TEMPLATE_SQL, [templateId, ownerAccountId]);
      return (res.rowCount ?? 0) > 0;
    },
    async get(ownerAccountId, templateId) {
      const { rows } = await getPool().query(GET_CUSTOM_AWARD_TEMPLATE_SQL, [templateId, ownerAccountId]);
      const r = rows[0];
      if (!r) return null;
      const maxRaw = r.max_grants;
      const maxGrants =
        maxRaw === null || maxRaw === undefined
          ? null
          : Number(maxRaw) > 0
            ? Number(maxRaw)
            : null;
      return {
        id: Number(r.id),
        title: r.title,
        titleKey: r.title_key,
        description: r.description,
        isPublic: r.is_public === true,
        maxGrants,
        grantsUsed: Number(r.grants_used ?? 0),
      };
    },
  };
}