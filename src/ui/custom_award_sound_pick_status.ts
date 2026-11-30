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
  if (control instanceof HTMLButtonElement) {
    control.disabled = soundPending;
  }
  if (!soundPending) return control;
  return wrapFriendAwardIssueControlWithSpinner(doc, control);
}

function wrapFriendAwardIssueControlWithSpinner(doc: Document, control: HTMLElement): HTMLElement {
  const wrap = doc.createElement('span');
  wrap.className = 'custom-award-issue-sound-wait';
  wrap.append(createFriendAwardSoundWaitSpinner(doc));
  const parent = control.parentElement;
  if (parent) {
    parent.insertBefore(wrap, control);
    wrap.append(control);
  } else {
    wrap.append(control);
  }
  return wrap;
}

/** Lift the control out of its spinner wrap without dropping it from the tree. */
function unwrapFriendAwardIssueControl(control: HTMLElement): void {
  const wrap = control.closest('.custom-award-issue-sound-wait');
  if (!wrap) return;
  const parent = wrap.parentElement;
  if (!parent) return;
  if (control.parentElement === wrap) {
    parent.insertBefore(control, wrap);
  }
  wrap.remove();
}

/** Drop spinner-only shells that lost their Issue / Send control during a bad unwrap. */
export function pruneEmptyFriendAwardIssueWaits(scope: Element): void {
  for (const wrap of [...scope.querySelectorAll('.custom-award-issue-sound-wait')]) {
    if (!wrap.querySelector('[data-fa-action="issue"], [data-fa-action="send"]')) {
      wrap.remove();
    }
  }
}

export function setFriendAwardIssueControlPending(
  doc: Document,
  control: HTMLElement,
  pending: boolean,
): void {
  if (control instanceof HTMLButtonElement) {
    control.disabled = pending;
  }
  if (pending) {
    control.setAttribute('aria-busy', 'true');
    const existingWrap = control.closest('.custom-award-issue-sound-wait');
    if (existingWrap) {
      if (!existingWrap.querySelector('.custom-award-sound-wait, .woc-spinner')) {
        existingWrap.prepend(createFriendAwardSoundWaitSpinner(doc));
      }
      return;
    }
    if (!control.parentElement) return;
    wrapFriendAwardIssueControlWithSpinner(doc, control);
    return;
  }
  control.removeAttribute('aria-busy');
  unwrapFriendAwardIssueControl(control);
}

/** True when the server says a clip is ready (or failed) but the card still shows picking. */
export function templateSoundPickUiBehind(
  root: Element,
  templates: ReadonlyArray<{ id: number; alertSoundStatus?: FriendAwardAlertSoundStatus }>,
): boolean {
  if (!root.isConnected) return false;
  for (const t of templates) {
    if (isFriendAwardSoundPickPending(t.alertSoundStatus)) continue;
    const rowEl =
      root.querySelector(`[data-custom-award-template="${t.id}"]`) ??
      root.querySelector(`[data-template-id="${t.id}"]`);
    if (!rowEl) continue;
    if (rowEl.querySelector('[data-fa-sound="pending"]')) return true;
    if (rowEl.querySelector('.custom-award-issue-sound-wait')) return true;
    const issue = rowEl.querySelector<HTMLButtonElement>('[data-fa-action="issue"]');
    if (issue?.disabled && issue.getAttribute('aria-busy') === 'true') return true;
  }
  return false;
}

/** Update spinners in place (no full list repaint; keeps open issue panels). */
export function patchTemplateSoundPickIndicators(
  root: Element,
  templates: ReadonlyArray<{ id: number; alertSoundStatus?: FriendAwardAlertSoundStatus }>,
): void {
  if (!root.isConnected) return;
  if (templates.length === 0) return;
  for (const t of templates) {
    const rowEl =
      root.querySelector(`[data-custom-award-template="${t.id}"]`) ??
      root.querySelector(`[data-template-id="${t.id}"]`);
    if (!rowEl) continue;
    const pending = isFriendAwardSoundPickPending(t.alertSoundStatus);
    const doc = rowEl.ownerDocument;
    const controls = new Set<HTMLElement>();
    for (const sel of [
      '[data-friend-award-sound-control]',
      '[data-fa-action="issue"]',
      '[data-fa-action="send"]',
    ] as const) {
      for (const control of rowEl.querySelectorAll<HTMLElement>(sel)) {
        controls.add(control);
      }
    }
    for (const control of controls) {
      setFriendAwardIssueControlPending(doc, control, pending);
    }
    if (!pending) {
      pruneEmptyFriendAwardIssueWaits(rowEl);
    }
  }
}
