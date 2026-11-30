/**
 * How a stored award image reaches clients: a same-origin, content-addressed path
 * (template id plus a checksum prefix) served from Postgres by
 * server/friend_award_image_routes.ts. Windows service URLs never reach a client.
 * The checksum prefix makes the path unguessable for unlisted awards and lets the
 * response be cached as immutable (an award's image never changes once stored).
 */

export const FRIEND_AWARD_IMAGE_ROUTE_PREFIX = '/api/friend-awards/images/';
const SHA_PREFIX_LEN = 16;
const KEY_RE = /^([1-9][0-9]{0,15})-([0-9a-f]{16})\.png$/;
const SHA_RE = /^[0-9a-f]{64}$/;

export interface FriendAwardImageFields {
  /** Ready: same-origin PNG path. */
  imageUrl?: string;
  /** Still generating: show the crest placeholder and keep polling. */
  imagePending?: true;
}

export function friendAwardImagePath(templateId: number, sha256: string): string | undefined {
  if (!Number.isSafeInteger(templateId) || templateId <= 0 || !SHA_RE.test(sha256)) return undefined;
  return `${FRIEND_AWARD_IMAGE_ROUTE_PREFIX}${templateId}-${sha256.slice(0, SHA_PREFIX_LEN)}.png`;
}

export function parseFriendAwardImageKey(key: string): { templateId: number; shaPrefix: string } | null {
  const m = KEY_RE.exec(key);
  if (!m) return null;
  const templateId = Number(m[1]);
  if (!Number.isSafeInteger(templateId)) return null;
  return { templateId, shaPrefix: m[2] };
}

/** SELECT columns for a joined (or the queried) custom_award_templates row. */
export function templateImageColumnsSql(alias: string): string {
  return `${alias}.id AS image_template_id, ${alias}.image_status AS image_status, ${alias}.image_sha256 AS image_sha256`;
}

/** Wire fields from a row that selected templateImageColumnsSql (all null without a template). */
export function friendAwardImageFields(row: Record<string, unknown>): FriendAwardImageFields {
  const status = row.image_status;
  if (status === 'pending') return { imagePending: true };
  if (status !== 'ready' || typeof row.image_sha256 !== 'string') return {};
  const url = friendAwardImagePath(Number(row.image_template_id), row.image_sha256);
  return url ? { imageUrl: url } : {};
}
