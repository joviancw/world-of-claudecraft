import { apiUrl } from '../client_origin';

/** Resolve a server-relative or absolute friend-award alert clip URL. */
export function resolveFriendAwardAlertSoundUrl(
  raw: string | undefined | null,
  base = '',
): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
  return apiUrl(trimmed, base);
}