// Staff undo for an issued friend award: soft-revoke for the recipient and free the
// template earn slot without blocking a future issue of the same title to that character
// (title_key is namespaced; recipient-initiated reject keeps the live key and still blocks).

import type { Pool } from 'pg';

/** Postgres TEXT cannot store U+0000; use an ASCII suffix on revoke instead. */
export const ADMIN_REVOKE_TITLE_KEY_SUFFIX = '#admin-revoked-';

export function adminRevokedTitleKey(awardId: number, titleKey: string): string {
  return `${titleKey}${ADMIN_REVOKE_TITLE_KEY_SUFFIX}${awardId}`;
}

export const ADMIN_REVOKE_CUSTOM_AWARD_SQL = `
UPDATE custom_awards a
SET rejected = true,
    hidden = true,
    visibility = 'secret',
    title_key = a.title_key || $3::text || a.id::text
WHERE a.id = $1::bigint AND a.realm = $2::text AND NOT a.rejected
RETURNING a.id, a.title, a.recipient_character_id, a.giver_character_id, a.template_id`;

export const FIND_ACTIVE_AWARD_BY_RECIPIENT_TITLE_SQL = `
SELECT a.id, a.realm, a.title, r.name AS recipient_name
FROM custom_awards a
JOIN characters r ON r.id = a.recipient_character_id
WHERE a.realm = $1
  AND NOT a.rejected
  AND lower(r.name) = lower($2)
  AND lower(a.title) = lower($3)
ORDER BY a.id DESC
LIMIT 5`;

/** Active grants for one recipient (interactive admin revoke menu). */
export const LIST_ACTIVE_AWARDS_BY_RECIPIENT_SQL = `
SELECT
  a.id,
  a.title,
  a.created_at,
  r.name AS recipient_name,
  g.name AS giver_name
FROM custom_awards a
JOIN characters r ON r.id = a.recipient_character_id
LEFT JOIN characters g ON g.id = a.giver_character_id
WHERE a.realm = $1
  AND NOT a.rejected
  AND lower(r.name) = lower($2)
ORDER BY a.id DESC`;

export interface AdminRevokeAwardRow {
  id: number;
  title: string;
  recipientCharacterId: number;
  giverCharacterId: number | null;
  templateId: number | null;
}

export async function adminRevokeCustomAward(
  getPool: () => Pool,
  realm: string,
  awardId: number,
): Promise<AdminRevokeAwardRow | null> {
  const { rows } = await getPool().query(ADMIN_REVOKE_CUSTOM_AWARD_SQL, [
    awardId,
    realm,
    ADMIN_REVOKE_TITLE_KEY_SUFFIX,
  ]);
  const r = rows[0];
  if (!r) return null;
  return {
    id: Number(r.id),
    title: String(r.title),
    recipientCharacterId: Number(r.recipient_character_id),
    giverCharacterId:
      r.giver_character_id === null || r.giver_character_id === undefined
        ? null
        : Number(r.giver_character_id),
    templateId:
      r.template_id === null || r.template_id === undefined ? null : Number(r.template_id),
  };
}
