/** Opaque storage filename for a template alert clip (no path traversal). */
export const FRIEND_AWARD_SOUND_KEY_RE = /^[0-9]+-[a-zA-Z0-9_-]+\.mp3$/;

export function sanitizeFriendAwardSoundCatalogId(catalogId: string): string | null {
  const trimmed = catalogId.trim();
  if (!trimmed || trimmed.length > 120) return null;
  if (!/^[a-zA-Z0-9_-]+$/.test(trimmed)) return null;
  return trimmed;
}

export function buildFriendAwardSoundStorageKey(
  templateId: number,
  catalogId: string,
): string | null {
  if (!Number.isInteger(templateId) || templateId <= 0) return null;
  const safe = sanitizeFriendAwardSoundCatalogId(catalogId);
  if (!safe) return null;
  const key = `${templateId}-${safe}.mp3`;
  return FRIEND_AWARD_SOUND_KEY_RE.test(key) ? key : null;
}

/** Relative API path (client supplies origin via apiUrl). */
export function friendAwardSoundApiPath(storageKey: string): string {
  return `/api/friend-awards/sounds/${encodeURIComponent(storageKey)}`;
}

export function isFriendAwardSoundStorageKey(key: string): boolean {
  return FRIEND_AWARD_SOUND_KEY_RE.test(key);
}