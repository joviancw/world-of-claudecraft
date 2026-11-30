// SQL boundary for player-awarded achievements (the *_db.ts convention; the
// service is server/custom_awards.ts). One row per award, keyed by stable
// character ids: the recipient row cascades with its character, the giver id
// is nulled on delete while the giver's name at award time is kept, so an
// award outlives the character that gave it.
//
// Retention: deliberately keep-forever, with no retention registration. Rows
// are human-rate (the per-giver daily cap bounds the table at cap x active
// characters per day) and each one is a player's keepsake; deleting old rows
// would erase a real award. A rejected award keeps its row (rejected = true)
// so the same giver cannot re-mint the title the recipient turned down.
//
// Takes a pool getter (read at query time, never at construction): db.ts
// applies CUSTOM_AWARDS_SCHEMA at boot, so this module stays './db'-free.

import type { Pool } from 'pg';
import { CUSTOM_AWARD_FEED_PAGE_SIZE } from '../src/sim/custom_award_feed_page';
import type { CustomAwardVisibility } from '../src/sim/custom_award_visibility';
import type { PatchScoreboardRow } from '../src/sim/patch_leaderboard';
import { customAwardPublicWire, customAwardRowFromDb } from './custom_award_wire';
import {
  type FriendAwardImageFields,
  friendAwardImageFields,
  templateImageColumnsSql,
} from './friend_award_image_wire';

export const CUSTOM_AWARD_VISIBILITY_SQL = `(
  CASE
    WHEN COALESCE(a.visibility, CASE WHEN a.hidden THEN 'secret' ELSE 'full' END) IN ('full', 'title_only', 'secret')
      THEN COALESCE(a.visibility, CASE WHEN a.hidden THEN 'secret' ELSE 'full' END)
    ELSE 'full'
  END
)`;

export const CUSTOM_AWARDS_SCHEMA = `
CREATE TABLE IF NOT EXISTS custom_awards (
  id BIGSERIAL PRIMARY KEY,
  realm TEXT NOT NULL,
  recipient_character_id INT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  giver_character_id INT REFERENCES characters(id) ON DELETE SET NULL,
  giver_name TEXT NOT NULL,
  title TEXT NOT NULL,
  title_key TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  template_id BIGINT,
  hidden BOOLEAN NOT NULL DEFAULT false,
  rejected BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS custom_awards_recipient_title
  ON custom_awards (recipient_character_id, title_key);
CREATE INDEX IF NOT EXISTS custom_awards_giver_time
  ON custom_awards (giver_character_id, created_at DESC);
`;

export const CUSTOM_AWARDS_SCHEMA_MIGRATION = `
ALTER TABLE custom_awards ADD COLUMN IF NOT EXISTS template_id BIGINT;
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'custom_awards_template_id_fkey'
  ) THEN
    ALTER TABLE custom_awards
      ADD CONSTRAINT custom_awards_template_id_fkey
      FOREIGN KEY (template_id) REFERENCES custom_award_templates(id) ON DELETE SET NULL;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS custom_awards_template_id
  ON custom_awards (template_id) WHERE template_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS custom_awards_account_inbox
  ON custom_awards (created_at DESC, id DESC);
ALTER TABLE custom_awards ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'full';
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'custom_awards_visibility_check'
  ) THEN
    ALTER TABLE custom_awards
      ADD CONSTRAINT custom_awards_visibility_check
      CHECK (visibility IN ('full', 'title_only', 'secret'));
  END IF;
END $$;
UPDATE custom_awards SET visibility = 'secret' WHERE hidden = true AND visibility = 'full';
UPDATE custom_awards SET hidden = true WHERE visibility = 'secret' AND hidden = false;
UPDATE custom_awards SET hidden = false WHERE visibility <> 'secret' AND hidden = true;
ALTER TABLE custom_awards ADD COLUMN IF NOT EXISTS alert_sound_storage_key TEXT;
`;

export const FIND_AWARD_RECIPIENT_SQL = `
SELECT c.id, c.account_id, c.name
FROM characters c
JOIN accounts a ON a.id = c.account_id
WHERE c.realm = $1
  AND (
    lower(COALESCE(NULLIF(trim(a.alias), ''), a.username)) = lower($2)
    OR lower(c.name) = lower($2)
  )
ORDER BY
  CASE WHEN lower(COALESCE(NULLIF(trim(a.alias), ''), a.username)) = lower($2) THEN 0 ELSE 1 END,
  c.level DESC,
  c.id ASC
LIMIT 1`;

// The daily cap and the duplicate rule land in ONE statement: the insert runs
// only while the giver is under the cap, and the unique index turns a repeat
// title into no row. An empty RETURNING is disambiguated by the count read.
export const INSERT_CUSTOM_AWARD_SQL = `
WITH recent AS (
  SELECT count(*)::int AS n FROM custom_awards a
  JOIN characters g ON g.id = a.giver_character_id
  WHERE g.account_id = (SELECT account_id FROM characters WHERE id = $2)
    AND a.created_at > now() - interval '1 day'
)
INSERT INTO custom_awards
  (realm, giver_character_id, recipient_character_id, giver_name, title, title_key, description, template_id)
SELECT $1, $2, $3, $4, $5, $6, $7, $9 FROM recent WHERE recent.n < $8
ON CONFLICT (recipient_character_id, title_key) DO NOTHING
RETURNING id`;

export const COUNT_RECENT_AWARDS_SQL = `
SELECT count(*)::int AS n FROM custom_awards a
JOIN characters g ON g.id = a.giver_character_id
WHERE g.account_id = (SELECT account_id FROM characters WHERE id = $1)
  AND a.created_at > now() - interval '1 day'`;

// The giver's CURRENT name when the character still exists (a rename shows
// through), the name at award time otherwise.
export const LIST_CUSTOM_AWARDS_SQL = `
SELECT a.id, a.title, a.description, a.hidden, ${CUSTOM_AWARD_VISIBILITY_SQL} AS visibility, a.created_at,
       COALESCE(g.name, a.giver_name) AS giver_name
FROM custom_awards a
LEFT JOIN characters g ON g.id = a.giver_character_id
JOIN characters r ON r.id = a.recipient_character_id
WHERE r.account_id = (SELECT account_id FROM characters WHERE id = $1)
  AND NOT a.rejected
ORDER BY a.created_at DESC, a.id DESC
LIMIT 200`;

export const LIST_CUSTOM_AWARDS_FOR_ACCOUNT_SQL = `
SELECT a.id, a.title, a.description, a.hidden, ${CUSTOM_AWARD_VISIBILITY_SQL} AS visibility, a.created_at,
       COALESCE(g.name, a.giver_name) AS giver_name
FROM custom_awards a
LEFT JOIN characters g ON g.id = a.giver_character_id
JOIN characters r ON r.id = a.recipient_character_id
WHERE r.account_id = $1 AND r.realm = $2 AND NOT a.rejected
ORDER BY a.created_at DESC, a.id DESC
LIMIT 200`;

export const LIST_GIVER_CUSTOM_AWARDS_SQL = `
SELECT a.id, a.title, a.description, a.created_at, r.name AS recipient_name,
       ${templateImageColumnsSql('t')}
FROM custom_awards a
JOIN characters r ON r.id = a.recipient_character_id
LEFT JOIN custom_award_templates t ON t.id = a.template_id
WHERE a.giver_character_id = $1 AND NOT a.rejected
ORDER BY a.created_at DESC, a.id DESC
LIMIT 200`;

export const LIST_GIVER_CUSTOM_AWARDS_FOR_ACCOUNT_SQL = `
SELECT a.id, a.title, a.description, a.created_at, r.name AS recipient_name,
       ${templateImageColumnsSql('t')}
FROM custom_awards a
JOIN characters r ON r.id = a.recipient_character_id
JOIN characters g ON g.id = a.giver_character_id
LEFT JOIN custom_award_templates t ON t.id = a.template_id
WHERE g.account_id = $1 AND g.realm = $2 AND NOT a.rejected
ORDER BY a.created_at DESC, a.id DESC
LIMIT 200`;

export const LIST_PUBLIC_CUSTOM_AWARDS_SQL = `
SELECT a.id, a.title, a.description, a.created_at,
       ${CUSTOM_AWARD_VISIBILITY_SQL} AS visibility,
       COALESCE(g.name, a.giver_name) AS giver_name
FROM custom_awards a
LEFT JOIN characters g ON g.id = a.giver_character_id
JOIN characters r ON r.id = a.recipient_character_id
WHERE r.realm = $1 AND lower(r.name) = lower($2) AND NOT a.rejected
  AND ${CUSTOM_AWARD_VISIBILITY_SQL} <> 'secret'
ORDER BY a.created_at DESC, a.id DESC
LIMIT 50`;

/** Visible friend awards for many leaderboard recipients (one round trip). */
export const LIST_PUBLIC_CUSTOM_AWARDS_FOR_RECIPIENTS_SQL = `
SELECT a.recipient_character_id, a.title,
       ${CUSTOM_AWARD_VISIBILITY_SQL} AS visibility,
       COALESCE(g.name, a.giver_name) AS giver_name
FROM custom_awards a
LEFT JOIN characters g ON g.id = a.giver_character_id
WHERE a.recipient_character_id = ANY($1::int[])
  AND NOT a.rejected AND ${CUSTOM_AWARD_VISIBILITY_SQL} <> 'secret'
ORDER BY a.recipient_character_id, a.created_at DESC, a.id DESC`;

export const LEADERBOARD_FRIEND_AWARDS_PER_CHARACTER = 24;

/** Every visible friend award on this realm (for the public hall page). */
export const LIST_REALM_FRIEND_AWARDS_HALL_SQL = `
SELECT r.account_id, r.name AS recipient_name,
       COALESCE(NULLIF(trim(ac.alias), ''), ac.username) AS account_alias,
       a.id, a.title, a.description,
       ${CUSTOM_AWARD_VISIBILITY_SQL} AS visibility,
       COALESCE(g.name, a.giver_name) AS giver_name,
       (extract(epoch from a.created_at) * 1000)::bigint AS created_at,
       COALESCE(
         a.alert_sound_storage_key,
         CASE WHEN t.alert_sound_status = 'ready' THEN t.alert_sound_storage_key ELSE NULL END
       ) AS alert_sound_storage_key,
       ${templateImageColumnsSql('t')}
FROM custom_awards a
JOIN characters r ON r.id = a.recipient_character_id
JOIN accounts ac ON ac.id = r.account_id
LEFT JOIN characters g ON g.id = a.giver_character_id
LEFT JOIN custom_award_templates t ON t.id = a.template_id
WHERE r.realm = $1 AND NOT a.rejected AND ${CUSTOM_AWARD_VISIBILITY_SQL} <> 'secret'
ORDER BY r.account_id, r.name, a.created_at DESC, a.id DESC
LIMIT $2`;

export const FRIEND_AWARDS_HALL_ROW_LIMIT = 5000;

export const INSERT_CUSTOM_AWARD_FROM_TEMPLATE_SQL = `
WITH tpl AS (
  SELECT t.id, t.owner_character_id, t.title, t.title_key, t.description, t.max_grants,
         CASE
           WHEN t.alert_sound_status = 'ready' THEN t.alert_sound_storage_key
           ELSE NULL
         END AS alert_sound_storage_key,
         (SELECT count(*)::int FROM custom_awards a WHERE a.template_id = t.id AND NOT a.rejected) AS used
  FROM custom_award_templates t
  WHERE t.id = $6::bigint
    AND t.owner_account_id = (SELECT account_id FROM characters WHERE id = $2 AND realm = $1)
  FOR UPDATE
),
recent AS (
  SELECT count(*)::int AS n FROM custom_awards a
  JOIN characters g ON g.id = a.giver_character_id
  WHERE g.account_id = (SELECT account_id FROM characters WHERE id = $2)
    AND a.created_at > now() - interval '1 day'
)
INSERT INTO custom_awards
  (realm, giver_character_id, recipient_character_id, giver_name, title, title_key, description, template_id, visibility, hidden, alert_sound_storage_key)
SELECT $1::text, $2, $3, $4::text, tpl.title, tpl.title_key, tpl.description, tpl.id,
       'full', false, tpl.alert_sound_storage_key
FROM tpl, recent
WHERE recent.n < $5::int
  AND tpl.id IS NOT NULL
  AND (tpl.max_grants IS NULL OR tpl.max_grants <= 0 OR tpl.used < tpl.max_grants)
ON CONFLICT (recipient_character_id, title_key) DO NOTHING
RETURNING id, alert_sound_storage_key`;

export const LIST_CUSTOM_AWARDS_INBOX_SQL = `
SELECT a.id, a.title, a.description, a.created_at,
       COALESCE(g.name, a.giver_name) AS giver_name,
       r.name AS recipient_name, a.recipient_character_id,
       r.account_id AS recipient_account_id,
       extract(epoch from p.updated_at) * 1000 AS recipient_portrait_updated_at,
       COALESCE(
         a.alert_sound_storage_key,
         CASE WHEN t.alert_sound_status = 'ready' THEN t.alert_sound_storage_key ELSE NULL END
       ) AS alert_sound_storage_key,
       ${templateImageColumnsSql('t')}
FROM custom_awards a
JOIN characters r ON r.id = a.recipient_character_id
LEFT JOIN characters g ON g.id = a.giver_character_id
LEFT JOIN account_portraits p ON p.account_id = r.account_id
LEFT JOIN custom_award_templates t ON t.id = a.template_id
WHERE r.account_id = $1 AND r.realm = $2
  AND NOT a.rejected
  AND a.id > $3
ORDER BY a.id ASC
LIMIT ${CUSTOM_AWARD_FEED_PAGE_SIZE}`;

/** Realm-wide feed of new awards (website issue and in-game grants). */
export const LIST_CUSTOM_AWARDS_ACTIVITY_SQL = `
SELECT a.id, a.title, a.description, a.created_at,
       COALESCE(g.name, a.giver_name) AS giver_name,
       r.name AS recipient_name, a.recipient_character_id,
       r.account_id AS recipient_account_id,
       extract(epoch from p.updated_at) * 1000 AS recipient_portrait_updated_at,
       COALESCE(
         a.alert_sound_storage_key,
         CASE WHEN t.alert_sound_status = 'ready' THEN t.alert_sound_storage_key ELSE NULL END
       ) AS alert_sound_storage_key,
       ${templateImageColumnsSql('t')}
FROM custom_awards a
JOIN characters r ON r.id = a.recipient_character_id
LEFT JOIN characters g ON g.id = a.giver_character_id
LEFT JOIN account_portraits p ON p.account_id = r.account_id
LEFT JOIN custom_award_templates t ON t.id = a.template_id
WHERE a.realm = $1 AND NOT a.rejected AND a.id > $2
  AND ${CUSTOM_AWARD_VISIBILITY_SQL} <> 'secret'
ORDER BY a.id ASC
LIMIT ${CUSTOM_AWARD_FEED_PAGE_SIZE}`;

export interface FriendAwardsHallDbRow {
  accountId: number;
  recipientName: string;
  accountAlias: string;
  id: number;
  title: string;
  description: string;
  giverName: string;
  alertSoundStorageKey: string | null;
  image: FriendAwardImageFields;
  createdAt: number;
}

export async function listRealmFriendAwardsHallRows(
  getPool: () => Pool,
  realm: string,
  rowLimit = FRIEND_AWARDS_HALL_ROW_LIMIT,
): Promise<FriendAwardsHallDbRow[]> {
  const limit = Math.max(1, Math.min(rowLimit, FRIEND_AWARDS_HALL_ROW_LIMIT));
  const { rows } = await getPool().query(LIST_REALM_FRIEND_AWARDS_HALL_SQL, [realm, limit]);
  const out: FriendAwardsHallDbRow[] = [];
  for (const row of rows) {
    const accountId = Number(row.account_id);
    if (!Number.isSafeInteger(accountId) || accountId <= 0) continue;
    const recipientName = typeof row.recipient_name === 'string' ? row.recipient_name : '';
    const awardId = Number(row.id);
    if (!recipientName || !Number.isInteger(awardId) || awardId <= 0) continue;
    const createdMs = Number(row.created_at);
    const mapped = customAwardRowFromDb({
      id: row.id,
      title: row.title,
      description: row.description,
      giver_name: row.giver_name,
      hidden: false,
      visibility: row.visibility,
      created_at: Number.isFinite(createdMs) ? new Date(createdMs) : new Date(0),
    });
    const pub = customAwardPublicWire(mapped);
    if (!pub.title) continue;
    const keyRaw = row.alert_sound_storage_key;
    const alertSoundStorageKey =
      typeof keyRaw === 'string' && keyRaw.trim() !== '' ? keyRaw.trim() : null;
    const accountAlias =
      typeof row.account_alias === 'string' && row.account_alias.trim() !== ''
        ? row.account_alias.trim()
        : recipientName;
    out.push({
      accountId,
      recipientName,
      accountAlias,
      id: pub.id,
      title: pub.title,
      description: pub.description,
      giverName: pub.giverName,
      alertSoundStorageKey,
      image: friendAwardImageFields(row),
      createdAt: pub.createdAt,
    });
  }
  return out;
}

export interface FriendAwardLeaderboardRow {
  title: string;
  giverName: string;
  visibility: CustomAwardVisibility;
}

export async function listPublicCustomAwardsForRecipients(
  getPool: () => Pool,
  recipientCharacterIds: readonly number[],
  perCharacter = LEADERBOARD_FRIEND_AWARDS_PER_CHARACTER,
): Promise<Map<number, FriendAwardLeaderboardRow[]>> {
  const ids = recipientCharacterIds.filter((id) => Number.isInteger(id) && id > 0);
  const out = new Map<number, FriendAwardLeaderboardRow[]>();
  if (ids.length === 0) return out;
  const { rows } = await getPool().query(LIST_PUBLIC_CUSTOM_AWARDS_FOR_RECIPIENTS_SQL, [ids]);
  const cap = Math.max(1, perCharacter);
  for (const row of rows) {
    const id = Number(row.recipient_character_id);
    if (!Number.isInteger(id)) continue;
    let list = out.get(id);
    if (!list) {
      list = [];
      out.set(id, list);
    }
    if (list.length >= cap) continue;
    const title = typeof row.title === 'string' ? row.title : '';
    const giverName = typeof row.giver_name === 'string' ? row.giver_name : '';
    const mapped = customAwardRowFromDb({
      id: 0,
      title,
      description: '',
      giver_name: giverName,
      hidden: false,
      visibility: row.visibility,
      created_at: new Date(0),
    });
    if (!title) continue;
    list.push({
      title,
      giverName: mapped.visibility === 'title_only' ? '' : giverName,
      visibility: mapped.visibility,
    });
  }
  return out;
}

export const SET_CUSTOM_AWARD_HIDDEN_SQL = `
UPDATE custom_awards a SET
  hidden = $3,
  visibility = CASE WHEN $3 THEN 'secret' ELSE 'full' END
FROM characters r
WHERE a.id = $1 AND a.recipient_character_id = r.id AND r.account_id = $2 AND NOT a.rejected`;

export const SET_CUSTOM_AWARD_VISIBILITY_SQL = `
UPDATE custom_awards a SET
  visibility = $3,
  hidden = ($3 = 'secret')
FROM characters r
WHERE a.id = $1 AND a.recipient_character_id = r.id AND r.account_id = $2 AND NOT a.rejected`;

export const REJECT_CUSTOM_AWARD_SQL = `
UPDATE custom_awards a SET rejected = true, hidden = true, visibility = 'secret'
FROM characters r
WHERE a.id = $1 AND a.recipient_character_id = r.id AND r.account_id = $2 AND NOT a.rejected`;

export const LIST_PATCH_SCOREBOARD_SQL = `
SELECT r.account_id,
       MIN(r.name) AS display_name,
       SUM(
         CASE WHEN t.max_grants = 1 THEN 2 ELSE 1 END
       )::int AS patch_score
FROM custom_awards a
JOIN characters r ON r.id = a.recipient_character_id
LEFT JOIN custom_award_templates t ON t.id = a.template_id
WHERE r.realm = $1 AND NOT a.rejected
GROUP BY r.account_id
HAVING SUM(CASE WHEN t.max_grants = 1 THEN 2 ELSE 1 END) > 0
ORDER BY patch_score DESC, MIN(r.name) ASC, r.account_id ASC
LIMIT $2`;

export interface AwardRecipient {
  characterId: number;
  accountId: number;
  name: string;
}

export interface CustomAwardInsert {
  giverCharacterId: number;
  giverName: string;
  recipientCharacterId: number;
  title: string;
  titleKey: string;
  description: string;
  dailyCap: number;
  templateId?: number | null;
}

export type CustomAwardInsertResult =
  | { kind: 'ok'; id: number; alertSoundStorageKey?: string | null }
  | { kind: 'duplicate' }
  | { kind: 'capped' }
  | { kind: 'exhausted' }
  | { kind: 'no_template' };

export interface CustomAwardInboxRow {
  id: number;
  title: string;
  description: string;
  giverName: string;
  recipientName: string;
  recipientCharacterId: number;
  recipientAccountId: number;
  recipientPortraitUpdatedAt: number | null;
  createdAt: number;
  alertSoundStorageKey?: string | null;
  image?: FriendAwardImageFields;
}

function mapCustomAwardInboxRow(r: Record<string, unknown>): CustomAwardInboxRow {
  const portraitRaw = r.recipient_portrait_updated_at;
  const portraitUpdatedAt =
    portraitRaw !== null && portraitRaw !== undefined && Number.isFinite(Number(portraitRaw))
      ? Math.floor(Number(portraitRaw))
      : null;
  const soundKeyRaw = r.alert_sound_storage_key;
  const alertSoundStorageKey =
    typeof soundKeyRaw === 'string' && soundKeyRaw.trim() !== '' ? soundKeyRaw.trim() : null;
  return {
    id: Number(r.id),
    title: String(r.title),
    description: String(r.description),
    giverName: String(r.giver_name),
    recipientName: String(r.recipient_name),
    recipientCharacterId: Number(r.recipient_character_id),
    recipientAccountId: Number(r.recipient_account_id),
    recipientPortraitUpdatedAt: portraitUpdatedAt,
    createdAt: new Date(String(r.created_at)).getTime(),
    alertSoundStorageKey,
    image: friendAwardImageFields(r),
  };
}

export interface CustomAwardRow {
  id: number;
  title: string;
  description: string;
  giverName: string;
  hidden: boolean;
  visibility: CustomAwardVisibility;
  createdAt: number;
}

export interface CustomAwardGivenRow {
  id: number;
  title: string;
  description: string;
  recipientName: string;
  createdAt: number;
  image?: FriendAwardImageFields;
}

export interface CustomAwardsStore {
  findRecipient(name: string): Promise<AwardRecipient | null>;
  insert(award: CustomAwardInsert): Promise<CustomAwardInsertResult>;
  listFor(recipientCharacterId: number): Promise<CustomAwardRow[]>;
  listForAccount(accountId: number): Promise<CustomAwardRow[]>;
  listGivenBy(giverCharacterId: number): Promise<CustomAwardGivenRow[]>;
  listGivenByAccount(accountId: number): Promise<CustomAwardGivenRow[]>;
  listPublicForRecipientName(recipientName: string): Promise<CustomAwardRow[]>;
  setHidden(recipientCharacterId: number, awardId: number, hidden: boolean): Promise<boolean>;
  setVisibility(
    recipientAccountId: number,
    awardId: number,
    visibility: CustomAwardVisibility,
  ): Promise<boolean>;
  listPatchScoreboard(realm: string, limit?: number): Promise<PatchScoreboardRow[]>;
  reject(recipientCharacterId: number, awardId: number): Promise<boolean>;
  insertFromTemplate(
    input: CustomAwardInsert & { templateId: number },
  ): Promise<CustomAwardInsertResult>;
  listInboxForAccount(accountId: number, sinceAwardId: number): Promise<CustomAwardInboxRow[]>;
  listRealmActivitySince(sinceAwardId: number): Promise<CustomAwardInboxRow[]>;
}

export function customAwardsStore(getPool: () => Pool, realm: string): CustomAwardsStore {
  return {
    async findRecipient(name) {
      const { rows } = await getPool().query(FIND_AWARD_RECIPIENT_SQL, [realm, name.trim()]);
      const row = rows[0];
      return row
        ? { characterId: Number(row.id), accountId: Number(row.account_id), name: row.name }
        : null;
    },
    async insert(a) {
      const { rows } = await getPool().query(INSERT_CUSTOM_AWARD_SQL, [
        realm,
        a.giverCharacterId,
        a.recipientCharacterId,
        a.giverName,
        a.title,
        a.titleKey,
        a.description,
        a.dailyCap,
        a.templateId ?? null,
      ]);
      if (rows[0]) return { kind: 'ok', id: Number(rows[0].id) };
      const recent = await getPool().query(COUNT_RECENT_AWARDS_SQL, [a.giverCharacterId]);
      return Number(recent.rows[0]?.n ?? 0) >= a.dailyCap
        ? { kind: 'capped' }
        : { kind: 'duplicate' };
    },
    async insertFromTemplate(a) {
      const { rows } = await getPool().query(INSERT_CUSTOM_AWARD_FROM_TEMPLATE_SQL, [
        realm,
        a.giverCharacterId,
        a.recipientCharacterId,
        a.giverName,
        a.dailyCap,
        a.templateId,
      ]);
      if (rows[0]) {
        const keyRaw = rows[0].alert_sound_storage_key;
        const alertSoundStorageKey =
          typeof keyRaw === 'string' && keyRaw.trim() !== '' ? keyRaw.trim() : null;
        return { kind: 'ok', id: Number(rows[0].id), alertSoundStorageKey };
      }
      const tpl = await getPool().query(
        `SELECT id, max_grants,
          (SELECT count(*)::int FROM custom_awards x WHERE x.template_id = $1 AND NOT x.rejected) AS used
         FROM custom_award_templates WHERE id = $1
           AND owner_account_id = (SELECT account_id FROM characters WHERE id = $2)`,
        [a.templateId, a.giverCharacterId],
      );
      if (!tpl.rows[0]) return { kind: 'no_template' };
      const maxG = tpl.rows[0].max_grants;
      const used = Number(tpl.rows[0].used ?? 0);
      if (maxG !== null && Number(maxG) > 0 && used >= Number(maxG)) return { kind: 'exhausted' };
      const recent = await getPool().query(COUNT_RECENT_AWARDS_SQL, [a.giverCharacterId]);
      if (Number(recent.rows[0]?.n ?? 0) >= a.dailyCap) return { kind: 'capped' };
      return { kind: 'duplicate' };
    },
    async listInboxForAccount(accountId, sinceAwardId) {
      const since = Math.max(0, sinceAwardId);
      const { rows } = await getPool().query(LIST_CUSTOM_AWARDS_INBOX_SQL, [
        accountId,
        realm,
        since,
      ]);
      return rows.map(mapCustomAwardInboxRow);
    },
    async listRealmActivitySince(sinceAwardId) {
      const since = Math.max(0, sinceAwardId);
      const { rows } = await getPool().query(LIST_CUSTOM_AWARDS_ACTIVITY_SQL, [realm, since]);
      return rows.map(mapCustomAwardInboxRow);
    },
    async listFor(recipientCharacterId) {
      const { rows } = await getPool().query(LIST_CUSTOM_AWARDS_SQL, [recipientCharacterId]);
      return rows.map((r) => customAwardRowFromDb(r));
    },
    async listForAccount(accountId) {
      const { rows } = await getPool().query(LIST_CUSTOM_AWARDS_FOR_ACCOUNT_SQL, [
        accountId,
        realm,
      ]);
      return rows.map((r) => customAwardRowFromDb(r));
    },
    async listGivenBy(giverCharacterId) {
      const { rows } = await getPool().query(LIST_GIVER_CUSTOM_AWARDS_SQL, [giverCharacterId]);
      return rows.map((r) => ({
        id: Number(r.id),
        title: r.title,
        description: r.description,
        recipientName: r.recipient_name,
        createdAt: new Date(r.created_at).getTime(),
        image: friendAwardImageFields(r),
      }));
    },
    async listGivenByAccount(accountId) {
      const { rows } = await getPool().query(LIST_GIVER_CUSTOM_AWARDS_FOR_ACCOUNT_SQL, [
        accountId,
        realm,
      ]);
      return rows.map((r) => ({
        id: Number(r.id),
        title: r.title,
        description: r.description,
        recipientName: r.recipient_name,
        createdAt: new Date(r.created_at).getTime(),
        image: friendAwardImageFields(r),
      }));
    },
    async listPublicForRecipientName(recipientName) {
      const { rows } = await getPool().query(LIST_PUBLIC_CUSTOM_AWARDS_SQL, [
        realm,
        recipientName.trim(),
      ]);
      return rows.map((r) => customAwardRowFromDb({ ...r, hidden: false }));
    },
    async setHidden(accountId, awardId, hidden) {
      const res = await getPool().query(SET_CUSTOM_AWARD_HIDDEN_SQL, [awardId, accountId, hidden]);
      return (res.rowCount ?? 0) > 0;
    },
    async setVisibility(accountId, awardId, visibility) {
      const res = await getPool().query(SET_CUSTOM_AWARD_VISIBILITY_SQL, [
        awardId,
        accountId,
        visibility,
      ]);
      return (res.rowCount ?? 0) > 0;
    },
    async listPatchScoreboard(realmName, limit = 5000) {
      const cap = Math.max(1, Math.min(limit, 5000));
      const { rows } = await getPool().query(LIST_PATCH_SCOREBOARD_SQL, [realmName, cap]);
      const mapped: PatchScoreboardRow[] = [];
      for (const row of rows) {
        const accountId = Number(row.account_id);
        const patchScore = Number(row.patch_score);
        const displayName = typeof row.display_name === 'string' ? row.display_name : '';
        if (!Number.isSafeInteger(accountId) || accountId <= 0 || !displayName || patchScore <= 0) {
          continue;
        }
        mapped.push({ accountId, displayName, patchScore });
      }
      return mapped;
    },
    async reject(accountId, awardId) {
      const res = await getPool().query(REJECT_CUSTOM_AWARD_SQL, [awardId, accountId]);
      return (res.rowCount ?? 0) > 0;
    },
  };
}
