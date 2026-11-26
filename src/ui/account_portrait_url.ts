import { apiUrl } from '../client_origin';

/** Cache-busted PNG URL for an uploaded account portrait, or null when none. */
export function accountPortraitUrl(
  base: string,
  accountId: number,
  updatedAt?: number | null,
): string | null {
  if (!Number.isInteger(accountId) || accountId <= 0) return null;
  const q = updatedAt && updatedAt > 0 ? `?v=${Math.floor(updatedAt)}` : '';
  return apiUrl(`/api/account/portrait/${accountId}${q}`, base);
}