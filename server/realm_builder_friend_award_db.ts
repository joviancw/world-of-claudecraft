// Latest visible friend awards for the Eastbrook monument spotlight.

import type { Pool } from 'pg';
import {
  FRIEND_AWARD_SPOTLIGHT_LIMIT,
  type FriendAwardSpotlightRow,
} from '../src/sim/content/realm_builder_friend_award_spotlight';

export const LIST_FRIEND_AWARD_SPOTLIGHT_SQL = `
SELECT a.created_at, a.title, r.name AS recipient_name,
       COALESCE(g.name, a.giver_name) AS giver_name
FROM custom_awards a
JOIN characters r ON r.id = a.recipient_character_id
LEFT JOIN characters g ON g.id = a.giver_character_id
WHERE r.realm = $1 AND NOT a.rejected AND NOT a.hidden
ORDER BY a.created_at DESC, a.id DESC
LIMIT $2`;

export async function listFriendAwardSpotlightRows(
  pool: Pool,
  realm: string,
  limit = FRIEND_AWARD_SPOTLIGHT_LIMIT,
): Promise<FriendAwardSpotlightRow[]> {
  const cap = Math.max(1, Math.min(limit, FRIEND_AWARD_SPOTLIGHT_LIMIT));
  const { rows } = await pool.query(LIST_FRIEND_AWARD_SPOTLIGHT_SQL, [realm, cap]);
  const out: FriendAwardSpotlightRow[] = [];
  for (const row of rows) {
    const recipientName = typeof row.recipient_name === 'string' ? row.recipient_name : '';
    const awardTitle = typeof row.title === 'string' ? row.title : '';
    const giverName = typeof row.giver_name === 'string' ? row.giver_name : '';
    const createdAt = row.created_at instanceof Date ? row.created_at : new Date(row.created_at);
    const ms = createdAt.getTime();
    if (!recipientName.trim() || !awardTitle.trim() || !Number.isFinite(ms)) continue;
    out.push({
      recipientName,
      awardTitle,
      giverName,
      createdAtMs: ms,
    });
  }
  return out;
}