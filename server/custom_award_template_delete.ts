// Delete a saved friend-award template only while no non-rejected grant exists.
// Cancels in-flight image jobs for the template in the same transaction.

import type { Pool } from 'pg';
import { inTransaction } from './award_image_requests_db';

export const FAIL_TEMPLATE_IMAGE_JOBS_SQL = `
UPDATE friend_award_image_requests
SET local_status = 'failed',
    last_error_code = 'template_deleted',
    last_error = 'template deleted',
    last_error_at = now(),
    next_attempt_at = now(),
    lease_token = NULL,
    lease_until = NULL,
    updated_at = now()
WHERE template_id = $1::bigint
  AND local_status NOT IN ('completed', 'failed')`;

export const DELETE_UNUSED_CUSTOM_AWARD_TEMPLATE_SQL = `
DELETE FROM custom_award_templates t
WHERE t.id = $1::bigint AND t.owner_account_id = $2::int
  AND (SELECT count(*)::int FROM custom_awards a WHERE a.template_id = t.id AND NOT a.rejected) = 0
RETURNING t.id`;

export const TEMPLATE_DELETE_LOCKED_SQL = `
SELECT 1 FROM custom_award_templates t
WHERE t.id = $1::bigint AND t.owner_account_id = $2::int
  AND (SELECT count(*)::int FROM custom_awards a WHERE a.template_id = t.id AND NOT a.rejected) > 0`;

export type CustomAwardTemplateDeleteOutcome = 'ok' | 'not_found' | 'locked';

export async function deleteUnusedCustomAwardTemplate(
  getPool: () => Pool,
  ownerAccountId: number,
  templateId: number,
): Promise<CustomAwardTemplateDeleteOutcome> {
  return inTransaction(getPool(), async (client) => {
    await client.query(FAIL_TEMPLATE_IMAGE_JOBS_SQL, [templateId]);
    const del = await client.query(DELETE_UNUSED_CUSTOM_AWARD_TEMPLATE_SQL, [
      templateId,
      ownerAccountId,
    ]);
    if (del.rows[0]) return 'ok';
    const locked = await client.query(TEMPLATE_DELETE_LOCKED_SQL, [templateId, ownerAccountId]);
    if (locked.rows[0]) return 'locked';
    return 'not_found';
  });
}
