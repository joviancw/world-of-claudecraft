import { type AccountPortraitSelf, fetchAccountPortraitSelf } from '../net/account_portrait_client';
import { ensureAccountPortraitLightboxWire } from './account_portrait_lightbox';
import {
  type AccountPortraitUploadResult,
  accountPortraitUploadHtml,
  uploadAccountPortrait,
} from './account_portrait_upload';
import { accountPortraitUrl } from './account_portrait_url';
import { esc } from './esc';
import { t } from './i18n';

export type AccountPortraitSession = Pick<
  AccountPortraitSelf,
  'accountId' | 'hasPortrait' | 'updatedAt'
>;

let sessionPortrait: AccountPortraitSession | null = null;

function portraitPreviewHtml(self: AccountPortraitSession | null, base: string): string {
  if (!self?.hasPortrait || !self.accountId) {
    return (
      `<div class="fa-portrait-preview fa-portrait-preview--empty">` +
      `<span class="fa-portrait-preview-empty">${esc(t('friendAwards.portraitNone'))}</span>` +
      `</div>`
    );
  }
  const url = accountPortraitUrl(base, self.accountId, self.updatedAt);
  if (!url) {
    return (
      `<div class="fa-portrait-preview fa-portrait-preview--empty">` +
      `<span class="fa-portrait-preview-empty">${esc(t('friendAwards.portraitNone'))}</span>` +
      `</div>`
    );
  }
  const label = t('friendAwards.portraitViewFull');
  return (
    `<div class="fa-portrait-preview">` +
    `<button type="button" class="account-portrait-chip portrait-chip portrait-md fa-portrait-preview-chip" ` +
    `data-portrait-url="${esc(url)}" aria-label="${esc(label)}">` +
    `<span class="portrait-ring">` +
    `<img class="portrait-img" src="${esc(url)}" alt="" decoding="async" draggable="false" />` +
    `</span></button>` +
    `</div>`
  );
}

function mergeSession(next: AccountPortraitUploadResult | AccountPortraitSelf): void {
  const accountId = 'accountId' in next && typeof next.accountId === 'number' ? next.accountId : 0;
  if (accountId > 0) {
    sessionPortrait = {
      accountId,
      hasPortrait: 'hasPortrait' in next ? next.hasPortrait : true,
      updatedAt: next.updatedAt ?? null,
    };
    return;
  }
  if (next.updatedAt) {
    sessionPortrait = sessionPortrait
      ? { ...sessionPortrait, hasPortrait: true, updatedAt: next.updatedAt }
      : null;
  }
}

export function peekAccountPortraitSession(): AccountPortraitSession | null {
  return sessionPortrait;
}

/** Mount upload controls plus a persistent portrait preview for the signed-in account. */
export async function mountAccountPortraitPanel(
  host: HTMLElement,
  base: string,
  token: string,
): Promise<void> {
  ensureAccountPortraitLightboxWire();
  const previewSlot = host.querySelector<HTMLElement>('.fa-portrait-preview-slot');
  const statusEl = host.querySelector<HTMLElement>('.fa-portrait-status');
  const paintPreview = (self: AccountPortraitSession | null): void => {
    if (!previewSlot) return;
    previewSlot.innerHTML = portraitPreviewHtml(self, base);
  };

  let self = sessionPortrait;
  if (!self) {
    const fetched = await fetchAccountPortraitSelf(base, token);
    if (fetched) {
      self = fetched;
      sessionPortrait = fetched;
    }
  }
  paintPreview(self);

  const fileInput = host.querySelector<HTMLInputElement>('.fa-portrait-file');
  fileInput?.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    const mime = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
    void file.arrayBuffer().then(async (buf) => {
      const result = await uploadAccountPortrait(base, token, buf, mime);
      if (statusEl) {
        statusEl.textContent = result.ok
          ? t('friendAwards.portraitSaved')
          : t('friendAwards.portraitFailed');
      }
      if (!result.ok) return;
      mergeSession(result);
      if (result.accountId && result.updatedAt) {
        paintPreview({
          accountId: result.accountId,
          hasPortrait: true,
          updatedAt: result.updatedAt,
        });
        return;
      }
      const refreshed = await fetchAccountPortraitSelf(base, token);
      if (refreshed) {
        sessionPortrait = refreshed;
        paintPreview(refreshed);
      }
    });
  });
}

export function accountPortraitPanelShellHtml(): string {
  return (
    `<div class="fa-portrait-block">` +
    `<div class="fa-portrait-preview-slot"></div>` +
    accountPortraitUploadHtml() +
    `<div class="fa-portrait-status" role="status"></div>` +
    `</div>`
  );
}
