import { apiUrl } from '../client_origin';

/**
 * Generated friend-award art on the wire: only the realm's own content-addressed
 * image path is accepted (never an absolute or foreign URL), and it resolves
 * against the API origin like every other same-origin asset.
 */

const IMAGE_PATH_RE = /^\/api\/friend-awards\/images\/[1-9][0-9]{0,15}-[0-9a-f]{16}\.png$/;

export interface FriendAwardImageFields {
  imageUrl?: string;
  imagePending?: boolean;
}

export function isFriendAwardImagePath(raw: unknown): raw is string {
  return typeof raw === 'string' && IMAGE_PATH_RE.test(raw);
}

/** The image fields of one API row (unknown or malformed values are dropped). */
export function parseFriendAwardImageFields(r: Record<string, unknown>): FriendAwardImageFields {
  if (isFriendAwardImagePath(r.imageUrl)) return { imageUrl: r.imageUrl };
  return r.imagePending === true ? { imagePending: true } : {};
}

/** Absolute URL for an accepted image path, or null. */
export function resolveFriendAwardImageUrl(raw: string | null | undefined, base = ''): string | null {
  return isFriendAwardImagePath(raw) ? apiUrl(raw, base) : null;
}
