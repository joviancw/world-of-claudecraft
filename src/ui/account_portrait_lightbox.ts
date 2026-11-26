import { t } from './i18n';

const BACKDROP_CLASS = 'account-portrait-lightbox-backdrop';

let lightboxOpen = false;

export function closeAccountPortraitLightbox(): void {
  document.querySelector(`.${BACKDROP_CLASS}`)?.remove();
  lightboxOpen = false;
}

export function openAccountPortraitLightbox(url: string): void {
  if (!url || lightboxOpen) return;
  const doc = document;
  const backdrop = doc.createElement('div');
  backdrop.className = BACKDROP_CLASS;
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', t('friendAwards.portraitViewFull'));
  const closeBtn = doc.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn btn-secondary account-portrait-lightbox-close';
  closeBtn.textContent = t('friendAwards.portraitLightboxClose');
  const img = doc.createElement('img');
  img.className = 'account-portrait-lightbox-img';
  img.src = url;
  img.alt = '';
  img.decoding = 'async';
  const onClose = (): void => closeAccountPortraitLightbox();
  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) onClose();
  });
  closeBtn.addEventListener('click', onClose);
  doc.addEventListener(
    'keydown',
    (ev) => {
      if (ev.key === 'Escape') onClose();
    },
    { once: true },
  );
  backdrop.append(closeBtn, img);
  doc.body.append(backdrop);
  lightboxOpen = true;
  closeBtn.focus();
}

let portraitClickDelegateWired = false;

export function ensureAccountPortraitLightboxWire(): void {
  if (portraitClickDelegateWired) return;
  wireAccountPortraitLightbox(document);
  portraitClickDelegateWired = true;
}

/** Delegate clicks on portrait chip buttons inside root. */
export function wireAccountPortraitLightbox(root: ParentNode): void {
  root.addEventListener('click', (ev) => {
    const target = ev.target;
    if (!(target instanceof Element)) return;
    const chip = target.closest<HTMLElement>('[data-portrait-url]');
    if (!chip) return;
    const url = chip.getAttribute('data-portrait-url');
    if (!url) return;
    ev.preventDefault();
    ev.stopPropagation();
    openAccountPortraitLightbox(url);
  });
}
