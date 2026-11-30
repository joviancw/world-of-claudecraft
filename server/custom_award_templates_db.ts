// Award templates a giver character authors in the Book of Deeds, then issues
// to other players (server/custom_award_grant.ts).

import type { Pool } from 'pg';
import {
  catalogShowsDescription,
  catalogVisibilityFromRow,
} from '../src/sim/custom_award_catalog_visibility';
import type { CustomAwardVisibility } from '../src/sim/custom_award_visibility';
import { parseCustomAwardVisibility } from '../src/sim/custom_award_visibility';
import {
  AWARD_IMAGE_SCHEMA,
  enqueueAwardImageRequest,
  inTransaction,
} from './award_image_requests_db';
import {
  type CustomAwardTemplateDeleteOutcome,
  deleteUnusedCustomAwardTemplate,
} from './custom_award_template_delete';
import {
  type FriendAwardImageFields,
  friendAwardImageFields,
  templateImageColumnsSql,
} from './friend_award_image_wire';
import {
  createFriendAwardUserSoundsStore,
  type FriendAwardUserSoundsStore,
} from './friend_award_user_sounds_db';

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
ALTER TABLE custom_award_templates ADD COLUMN IF NOT EXISTS default_visibility TEXT NOT NULL DEFAULT 'full';
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'custom_award_templates_default_visibility_check'
  ) THEN
    ALTER TABLE custom_award_templates
      ADD CONSTRAINT custom_award_templates_default_visibility_check
      CHECK (default_visibility IN ('full', 'title_only', 'secret'));
  END IF;
END$$;
ALTER TABLE custom_award_templates ADD COLUMN IF NOT EXISTS alert_sound_status TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE custom_award_templates ADD COLUMN IF NOT EXISTS alert_sound_catalog_id TEXT;
ALTER TABLE custom_award_templates ADD COLUMN IF NOT EXISTS alert_sound_storage_key TEXT;
ALTER TABLE custom_award_templates ADD COLUMN IF NOT EXISTS alert_sound_picked_at TIMESTAMPTZ;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'custom_award_templates_alert_sound_status_check'
  ) THEN
    ALTER TABLE custom_award_templates
      ADD CONSTRAINT custom_award_templates_alert_sound_status_check
      CHECK (alert_sound_status IN ('pending', 'ready', 'failed'));
  END IF;
END$$;
${AWARD_IMAGE_SCHEMA}`;

export const SET_CUSTOM_AWARD_TEMPLATE_ALERT_SOUND_SQL = `
UPDATE custom_award_templates
SET alert_sound_status = $2::text,
    alert_sound_catalog_id = $3::text,
    alert_sound_storage_key = $4::text,
    alert_sound_picked_at = CASE WHEN $2::text = 'ready' THEN now() ELSE alert_sound_picked_at END
WHERE id = $1`;

/** Catalog ids of clips other templates already own: a new pick must not reuse them. */
export const LIST_USED_ALERT_SOUND_IDS_SQL = `
SELECT DISTINCT alert_sound_catalog_id
FROM custom_award_templates
WHERE realm = $1 AND id <> $2
  AND alert_sound_status = 'ready' AND alert_sound_catalog_id IS NOT NULL`;

const GRANTS_USED_SUBQUERY = `(
  SELECT count(*)::int FROM custom_awards a
  WHERE a.template_id = custom_award_templates.id AND NOT a.rejected
)`;

export const LIST_CUSTOM_AWARD_TEMPLATES_SQL = `
SELECT id, title, description, is_public, default_visibility, max_grants,
       ${GRANTS_USED_SUBQUERY} AS grants_used,
       alert_sound_status, alert_sound_storage_key,
       ${templateImageColumnsSql('custom_award_templates')},
       created_at
FROM custom_award_templates
WHERE owner_character_id = $1
ORDER BY created_at DESC, id DESC
LIMIT 100`;

export const LIST_CUSTOM_AWARD_TEMPLATES_FOR_ACCOUNT_SQL = `
SELECT id, title, description, is_public, default_visibility, max_grants,
       ${GRANTS_USED_SUBQUERY} AS grants_used,
       alert_sound_status, alert_sound_storage_key,
       ${templateImageColumnsSql('custom_award_templates')},
       created_at
FROM custom_award_templates
WHERE owner_account_id = $1 AND realm = $2
ORDER BY created_at DESC, id DESC
LIMIT 100`;

// Who earned this template (newest first, bounded): the catalog shows them. An
// award a recipient hid or set secret stays off the public list.
export const CATALOG_RECIPIENTS_PER_TEMPLATE = 25;

const CATALOG_RECIPIENTS_SUBQUERY = `(
  SELECT COALESCE(array_agg(x.name ORDER BY x.created_at DESC, x.id DESC), ARRAY[]::text[])
  FROM (
    SELECT rc.name, a.created_at, a.id
    FROM custom_awards a
    JOIN characters rc ON rc.id = a.recipient_character_id
    WHERE a.template_id = t.id AND NOT a.rejected
      AND COALESCE(a.visibility, CASE WHEN a.hidden THEN 'secret' ELSE 'full' END) <> 'secret'
    ORDER BY a.created_at DESC, a.id DESC
    LIMIT ${CATALOG_RECIPIENTS_PER_TEMPLATE}
  ) x
)`;

export const LIST_CUSTOM_AWARD_CATALOG_SQL = `
SELECT t.id, t.title, t.description, t.default_visibility, t.max_grants, t.created_at,
       (SELECT count(*)::int FROM custom_awards a WHERE a.template_id = t.id AND NOT a.rejected) AS grants_used,
       c.name AS author_name,
       ${CATALOG_RECIPIENTS_SUBQUERY} AS recipients,
       t.alert_sound_status,
       CASE WHEN t.alert_sound_status = 'ready' THEN t.alert_sound_storage_key ELSE NULL END AS alert_sound_storage_key,
       ${templateImageColumnsSql('t')}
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
  (realm, owner_character_id, owner_account_id, title, title_key, description, is_public, max_grants, default_visibility)
SELECT $2, $1, acct.account_id, $3, $4, $5, $6, $7, $8 FROM acct, owned
WHERE owned.n < $9
ON CONFLICT (owner_account_id, title_key) WHERE owner_account_id IS NOT NULL DO NOTHING
RETURNING id`;

export const DELETE_CUSTOM_AWARD_TEMPLATE_SQL = `
DELETE FROM custom_award_templates WHERE id = $1 AND owner_account_id = $2 RETURNING id`;

export const GET_CUSTOM_AWARD_TEMPLATE_SQL = `
SELECT id, title, title_key, description, is_public, default_visibility, max_grants,
       (SELECT count(*)::int FROM custom_awards a WHERE a.template_id = custom_award_templates.id AND NOT a.rejected) AS grants_used,
       ${templateImageColumnsSql('custom_award_templates')}
FROM custom_award_templates
WHERE id = $1 AND owner_account_id = $2`;

export const PATCH_CUSTOM_AWARD_TEMPLATE_SQL = `
UPDATE custom_award_templates
SET is_public = COALESCE($3::boolean, is_public),
    max_grants = CASE WHEN $5::boolean THEN $4::int ELSE max_grants END,
    default_visibility = COALESCE($6::text, default_visibility)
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

export type FriendAwardTemplateAlertSoundStatus = 'pending' | 'ready' | 'failed';

function parseTemplateAlertSoundStatus(raw: unknown): FriendAwardTemplateAlertSoundStatus {
  const s = typeof raw === 'string' ? raw : '';
  if (s === 'ready' || s === 'failed') return s;
  return 'pending';
}

export interface CustomAwardTemplateRow {
  id: number;
  title: string;
  description: string;
  isPublic: boolean;
  defaultVisibility: CustomAwardVisibility;
  maxGrants: number | null;
  grantsUsed: number;
  alertSoundStatus: FriendAwardTemplateAlertSoundStatus;
  alertSoundStorageKey: string | null;
  /** Generated award art reference (crest placeholder while pending). */
  image: FriendAwardImageFields;
  createdAt: number;
}

export interface CustomAwardCatalogRow {
  id: number;
  title: string;
  description: string;
  authorName: string;
  maxGrants: number | null;
  grantsUsed: number;
  /** Character names that earned it (public ones only, newest first). */
  recipients: string[];
  alertSoundStatus: FriendAwardTemplateAlertSoundStatus;
  alertSoundStorageKey: string | null;
  /** Generated award art reference (crest placeholder while pending). */
  image: FriendAwardImageFields;
  createdAt: number;
}

export interface CustomAwardTemplateRecord {
  id: number;
  title: string;
  titleKey: string;
  description: string;
  isPublic: boolean;
  defaultVisibility: CustomAwardVisibility;
  maxGrants: number | null;
  grantsUsed: number;
  image?: FriendAwardImageFields;
}

export interface CustomAwardTemplatesStore {
  /** Player-made clips the sound picker prefers (their own table, same pool). */
  userSounds: FriendAwardUserSoundsStore;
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
    defaultVisibility: CustomAwardVisibility,
    maxPerOwner: number,
    /** Queue the award's one image request in the same transaction as the insert. */
    options?: { imageRequestId?: string },
  ): Promise<{ kind: 'ok'; id: number } | { kind: 'duplicate' } | { kind: 'capped' }>;
  setAlertSoundStatus(
    templateId: number,
    status: 'pending' | 'ready' | 'failed',
    catalogId: string | null,
    storageKey: string | null,
  ): Promise<void>;
  /** Sound catalog ids already assigned to other templates (excluding this one). */
  listUsedAlertSoundIds(excludeTemplateId: number): Promise<string[]>;
  patch(
    ownerAccountId: number,
    templateId: number,
    fields: {
      isPublic?: boolean | null;
      defaultVisibility?: CustomAwardVisibility | null;
      maxGrants?: number | null;
      title?: string;
      description?: string;
    },
  ): Promise<CustomAwardTemplatePatchResult>;
  delete(ownerAccountId: number, templateId: number): Promise<CustomAwardTemplateDeleteOutcome>;
  get(ownerAccountId: number, templateId: number): Promise<CustomAwardTemplateRecord | null>;
}

function rowToTemplate(r: Record<string, unknown>): CustomAwardTemplateRow {
  const maxRaw = r.max_grants;
  const maxGrants =
    maxRaw === null || maxRaw === undefined ? null : Number(maxRaw) > 0 ? Number(maxRaw) : null;
  const storedVisibility =
    parseCustomAwardVisibility(r.default_visibility) ?? ('full' as CustomAwardVisibility);
  const isPublic = r.is_public === true;
  return {
    id: Number(r.id),
    title: String(r.title),
    description: String(r.description),
    isPublic,
    defaultVisibility: catalogVisibilityFromRow(isPublic, storedVisibility),
    maxGrants,
    grantsUsed: Number(r.grants_used ?? 0),
    alertSoundStatus: parseTemplateAlertSoundStatus(r.alert_sound_status),
    alertSoundStorageKey:
      typeof r.alert_sound_storage_key === 'string' && r.alert_sound_storage_key.trim() !== ''
        ? r.alert_sound_storage_key.trim()
        : null,
    image: friendAwardImageFields(r),
    createdAt: new Date(r.created_at as string).getTime(),
  };
}

export function customAwardTemplatesStore(
  getPool: () => Pool,
  realm: string,
): CustomAwardTemplatesStore {
  return {
    userSounds: createFriendAwardUserSoundsStore(getPool),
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
        const catalogVisibility = catalogVisibilityFromRow(
          true,
          parseCustomAwardVisibility(r.default_visibility) ?? ('full' as CustomAwardVisibility),
        );
        const grantsUsed = Number(r.grants_used ?? 0);
        const description = catalogShowsDescription(catalogVisibility, grantsUsed)
          ? String(r.description)
          : '';
        const recipients = Array.isArray(r.recipients)
          ? (r.recipients as unknown[]).filter(
              (n): n is string => typeof n === 'string' && n !== '',
            )
          : [];
        const keyRaw = r.alert_sound_storage_key;
        const alertSoundStorageKey =
          typeof keyRaw === 'string' && keyRaw.trim() !== '' ? keyRaw.trim() : null;
        return {
          id: Number(r.id),
          title: String(r.title),
          description,
          authorName: String(r.author_name ?? ''),
          maxGrants,
          grantsUsed,
          recipients,
          alertSoundStatus: parseTemplateAlertSoundStatus(r.alert_sound_status),
          alertSoundStorageKey,
          image: friendAwardImageFields(r),
          createdAt: new Date(r.created_at as string).getTime(),
        };
      });
    },
    async create(
      ownerCharacterId,
      title,
      titleKey,
      description,
      isPublic,
      maxGrants,
      defaultVisibility,
      maxPerOwner,
      options,
    ) {
      const params = [
        ownerCharacterId,
        realm,
        title,
        titleKey,
        description,
        isPublic,
        maxGrants,
        defaultVisibility,
        maxPerOwner,
      ];
      const requestId = options?.imageRequestId;
      const id = requestId
        ? await inTransaction(getPool(), async (client) => {
            const { rows } = await client.query(INSERT_CUSTOM_AWARD_TEMPLATE_SQL, params);
            if (!rows[0]) return null;
            const templateId = Number(rows[0].id);
            await enqueueAwardImageRequest(client, {
              realm,
              templateId,
              requestId,
              title,
              description,
            });
            return templateId;
          })
        : await getPool()
            .query(INSERT_CUSTOM_AWARD_TEMPLATE_SQL, params)
            .then(({ rows }) => (rows[0] ? Number(rows[0].id) : null));
      if (id !== null) return { kind: 'ok', id };
      const dup = await getPool().query(
        `SELECT 1 FROM custom_award_templates t
         WHERE t.owner_account_id = (SELECT account_id FROM characters WHERE id = $1)
           AND t.title_key = $2 LIMIT 1`,
        [ownerCharacterId, titleKey],
      );
      return dup.rows[0] ? { kind: 'duplicate' } : { kind: 'capped' };
    },
    async setAlertSoundStatus(templateId, status, catalogId, storageKey) {
      await getPool().query(SET_CUSTOM_AWARD_TEMPLATE_ALERT_SOUND_SQL, [
        templateId,
        status,
        catalogId,
        storageKey,
      ]);
    },
    async listUsedAlertSoundIds(excludeTemplateId) {
      const { rows } = await getPool().query(LIST_USED_ALERT_SOUND_IDS_SQL, [
        realm,
        excludeTemplateId,
      ]);
      return rows.map((r) => String(r.alert_sound_catalog_id));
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
      const defaultVisibility =
        fields.defaultVisibility === undefined ? null : fields.defaultVisibility;
      const touchMax = fields.maxGrants !== undefined;
      const maxVal = fields.maxGrants === undefined ? null : fields.maxGrants;
      if (isPublic !== null || defaultVisibility !== null || touchMax) {
        const { rows } = await getPool().query(PATCH_CUSTOM_AWARD_TEMPLATE_SQL, [
          templateId,
          ownerAccountId,
          isPublic,
          maxVal,
          touchMax,
          defaultVisibility,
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
      return deleteUnusedCustomAwardTemplate(getPool, ownerAccountId, templateId);
    },
    async get(ownerAccountId, templateId) {
      const { rows } = await getPool().query(GET_CUSTOM_AWARD_TEMPLATE_SQL, [
        templateId,
        ownerAccountId,
      ]);
      const r = rows[0];
      if (!r) return null;
      const maxRaw = r.max_grants;
      const maxGrants =
        maxRaw === null || maxRaw === undefined ? null : Number(maxRaw) > 0 ? Number(maxRaw) : null;
      const defaultVisibility =
        parseCustomAwardVisibility(r.default_visibility) ?? ('full' as CustomAwardVisibility);
      return {
        id: Number(r.id),
        title: r.title,
        titleKey: r.title_key,
        description: r.description,
        isPublic: r.is_public === true,
        defaultVisibility,
        maxGrants,
        grantsUsed: Number(r.grants_used ?? 0),
        image: friendAwardImageFields(r),
      };
    },
  };
}
