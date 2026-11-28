// Rules for a player's own award clip (recorded or uploaded): the length and size
// caps, the name cleanup, and how a clip is named in the picker's catalog. Shared
// by the server (validation) and the client (pre-checks); pure and DOM-free.

/** A clip can be at most this long. The server enforces it by decoding, not by trust. */
export const USER_SOUND_MAX_SECONDS = 10;
/** Upload byte cap. A 10 s clip is far smaller; this only bounds what the server reads. */
export const USER_SOUND_MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
export const USER_SOUND_NAME_MAX = 60;
export const USER_SOUND_TRANSCRIPT_MAX = 200;

/** Catalog id prefix that marks a clip as player-made in the picker. */
export const USER_SOUND_CATALOG_PREFIX = 'user-';

export type UserSoundLabelStatus = 'pending' | 'ready' | 'failed';

/** One of the player's own clips as the client sees it. */
export interface UserSoundView {
  id: number;
  name: string;
  seconds: number;
  labelStatus: UserSoundLabelStatus;
  labels: string[];
  /** What is said in the clip (speech to text); empty when it has no speech. */
  transcript: string;
  /** Server-relative playback path; resolve with the page's API base. */
  audioUrl: string;
}

export type UserSoundUploadFailure = 'too_long' | 'invalid' | 'too_large' | 'failed';

export function userSoundCatalogId(id: number): string {
  return `${USER_SOUND_CATALOG_PREFIX}${id}`;
}

/** The clip id inside a catalog id, or null when it is not a player clip. */
export function parseUserSoundCatalogId(catalogId: string): number | null {
  const m = /^user-([0-9]+)$/.exec(catalogId);
  if (!m) return null;
  const id = Number(m[1]);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** Trim, collapse whitespace, drop control characters, and clamp the length. */
export function cleanUserSoundName(raw: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: stripping control chars is the point
  const noControl = raw.replace(/[\u0000-\u001f\u007f]/g, ' ');
  const collapsed = noControl.replace(/\s+/g, ' ').trim();
  return Array.from(collapsed).slice(0, USER_SOUND_NAME_MAX).join('').trim();
}

/** The spoken words of a clip: control characters dropped, whitespace collapsed, length clamped. */
export function cleanUserSoundTranscript(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  // biome-ignore lint/suspicious/noControlCharactersInRegex: stripping control chars is the point
  const noControl = raw.replace(/[\u0000-\u001f\u007f]/g, ' ');
  const collapsed = noControl.replace(/\s+/g, ' ').trim();
  return Array.from(collapsed).slice(0, USER_SOUND_TRANSCRIPT_MAX).join('').trim();
}

export function parseUserSoundLabelStatus(raw: unknown): UserSoundLabelStatus {
  return raw === 'ready' || raw === 'failed' ? raw : 'pending';
}
