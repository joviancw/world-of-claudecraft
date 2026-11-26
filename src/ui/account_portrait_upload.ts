import { apiUrl } from '../client_origin';
import { t } from './i18n';

export interface AccountPortraitUploadResult {
  ok: boolean;
  accountId?: number;
  updatedAt?: number | null;
}

export async function uploadAccountPortrait(
  base: string,
  token: string,
  bytes: ArrayBuffer,
  contentType: 'image/png' | 'image/jpeg' = 'image/png',
): Promise<AccountPortraitUploadResult> {
  try {
    const res = await fetch(apiUrl('/api/account/portrait', base), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': contentType },
      body: bytes,
    });
    if (!res.ok) return { ok: false };
    const data = (await res.json()) as { updatedAt?: unknown; accountId?: unknown };
    const updatedAt =
      typeof data.updatedAt === 'number' && Number.isFinite(data.updatedAt)
        ? Math.floor(data.updatedAt)
        : null;
    const accountId = typeof data.accountId === 'number' ? data.accountId : undefined;
    return { ok: true, updatedAt, accountId };
  } catch {
    return { ok: false };
  }
}

export function accountPortraitUploadHtml(): string {
  return (
    `<div class="fa-portrait-upload">` +
    `<label class="fa-portrait-label">` +
    `<span>${t('friendAwards.portraitUpload')}</span>` +
    `<input type="file" accept="image/png,image/jpeg" class="fa-portrait-file" />` +
    `</label>` +
    `<p class="fa-portrait-help">${t('friendAwards.portraitUploadHelp')}</p>` +
    `</div>`
  );
}
