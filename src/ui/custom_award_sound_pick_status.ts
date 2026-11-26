// Alert-sound pick state for friend-award templates (UI-only).

export type FriendAwardAlertSoundStatus = 'pending' | 'ready' | 'failed';

export function parseFriendAwardAlertSoundStatus(
  raw: unknown,
): FriendAwardAlertSoundStatus | undefined {
  if (raw === 'pending' || raw === 'ready' || raw === 'failed') return raw;
  if (typeof raw === 'string') {
    const v = raw.trim();
    if (v === 'pending' || v === 'ready' || v === 'failed') return v;
  }
  return undefined;
}

export function isFriendAwardSoundPickPending(
  status: FriendAwardAlertSoundStatus | undefined,
): boolean {
  return status === 'pending';
}

export function createFriendAwardSoundWaitSpinner(doc: Document): HTMLSpanElement {
  const el = doc.createElement('span');
  el.className = 'woc-spinner custom-award-sound-wait';
  el.setAttribute('aria-hidden', 'true');
  return el;
}

export function markFriendAwardIssueSoundControl(control: HTMLElement): void {
  control.dataset.friendAwardSoundControl = '1';
}

/** Wrap a control with the shared spinner when the alert clip is still picking. */
export function wrapCustomAwardIssueControl(
  doc: Document,
  control: HTMLElement,
  soundPending: boolean,
): HTMLElement {
  markFriendAwardIssueSoundControl(control);
  if (!soundPending) return control;
  return wrapFriendAwardIssueControlWithSpinner(doc, control);
}

function wrapFriendAwardIssueControlWithSpinner(doc: Document, control: HTMLElement): HTMLElement {
  const wrap = doc.createElement('span');
  wrap.className = 'custom-award-issue-sound-wait';
  wrap.append(createFriendAwardSoundWaitSpinner(doc), control);
  return wrap;
}

export function setFriendAwardIssueControlPending(
  doc: Document,
  control: HTMLElement,
  pending: boolean,
): void {
  const wrapParent = control.parentElement;
  const inWrap =
    wrapParent !== null && wrapParent.classList.contains('custom-award-issue-sound-wait');
  if (pending) {
    control.setAttribute('aria-busy', 'true');
    if (inWrap) {
      if (!wrapParent.querySelector('.custom-award-sound-wait')) {
        wrapParent.prepend(createFriendAwardSoundWaitSpinner(doc));
      }
      return;
    }
    const parent = control.parentElement;
    if (!parent) return;
    const wrap = wrapFriendAwardIssueControlWithSpinner(doc, control);
    parent.replaceChild(wrap, control);
    return;
  }
  control.removeAttribute('aria-busy');
  if (inWrap && wrapParent) {
    wrapParent.replaceWith(control);
  }
}

/** Update spinners in place (no full list repaint; keeps open issue panels). */
export function patchTemplateSoundPickIndicators(
  root: Element,
  templates: ReadonlyArray<{ id: number; alertSoundStatus?: FriendAwardAlertSoundStatus }>,
): void {
  if (!root.isConnected) return;
  for (const t of templates) {
    const rowEl =
      root.querySelector(`[data-custom-award-template="${t.id}"]`) ??
      root.querySelector(`[data-template-id="${t.id}"]`);
    if (!rowEl) continue;
    const pending = isFriendAwardSoundPickPending(t.alertSoundStatus);
    const doc = rowEl.ownerDocument;
    for (const control of rowEl.querySelectorAll<HTMLElement>('[data-friend-award-sound-control]')) {
      setFriendAwardIssueControlPending(doc, control, pending);
    }
  }
}