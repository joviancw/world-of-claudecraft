import { apiUrl } from '../client_origin';

export interface AccountPortraitSelf {
  accountId: number;
  hasPortrait: boolean;
  updatedAt: number | null;
}

export async function fetchAccountPortraitSelf(
  base: string,
  token: string,
): Promise<AccountPortraitSelf | null> {
  try {
    const res = await fetch(apiUrl('/api/account/portrait', base), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      accountId?: unknown;
      hasPortrait?: unknown;
      updatedAt?: unknown;
    };
    const accountId = typeof data.accountId === 'number' ? data.accountId : 0;
    const hasPortrait = data.hasPortrait === true;
    const updatedAt =
      typeof data.updatedAt === 'number' && Number.isFinite(data.updatedAt)
        ? Math.floor(data.updatedAt)
        : null;
    if (!Number.isInteger(accountId) || accountId <= 0) return null;
    return { accountId, hasPortrait, updatedAt: hasPortrait ? updatedAt : null };
  } catch {
    return null;
  }
}
