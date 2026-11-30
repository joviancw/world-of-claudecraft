import {
  previewFriendAwardAlertSound,
  stopFriendAwardAlertPreview,
} from '../game/friend_award_alert_preview';
import { customAwardSlotsLabel } from './custom_award_slots_label';
import { esc } from './esc';
import { createFriendAwardArt } from './friend_award_art';
import { formatDateTime, t } from './i18n';

export interface FriendAwardHallDetail {
  kind: 'hall';
  id: number;
  title: string;
  description: string;
  recipientName: string;
  giverName: string;
  createdAt?: number;
  alertSoundUrl?: string;
  imageUrl?: string;
  imagePending?: boolean;
}

export interface FriendAwardCatalogDetail {
  kind: 'catalog';
  id: number;
  title: string;
  description: string;
  authorName: string;
  maxGrants: number | null;
  grantsUsed: number;
  exhausted: boolean;
  recipients?: readonly string[];
  alertSoundUrl?: string;
  imageUrl?: string;
  imagePending?: boolean;
}

export type FriendAwardDetailPayload = FriendAwardHallDetail | FriendAwardCatalogDetail;

/** Optional My creations actions when the detail is one of your templates. */
export interface FriendAwardDetailDialogOptions {
  templateDelete?: {
    grantsUsed: number;
    onDelete: () => Promise<boolean>;
  };
}

const BACKDROP_CLASS = 'friend-award-detail-backdrop';

let open = false;

export function closeFriendAwardDetailDialog(): void {
  stopFriendAwardAlertPreview();
  document.querySelector(`.${BACKDROP_CLASS}`)?.remove();
  open = false;
}

function row(doc: Document, labelKey: Parameters<typeof t>[0], value: string): HTMLElement {
  const p = doc.createElement('p');
  p.className = 'friend-award-detail-row';
  p.innerHTML = `<span class="friend-award-detail-k">${esc(t(labelKey))}</span> ${esc(value)}`;
  return p;
}

export function openFriendAwardDetailDialog(
  payload: FriendAwardDetailPayload,
  soundBase = '',
  options?: FriendAwardDetailDialogOptions,
): void {
  if (open) closeFriendAwardDetailDialog();
  previewFriendAwardAlertSound(payload.alertSoundUrl, soundBase);
  const doc = document;
  const backdrop = doc.createElement('div');
  backdrop.className = BACKDROP_CLASS;
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-labelledby', 'friend-award-detail-title');

  const card = doc.createElement('div');
  card.className = 'friend-award-detail-card';

  const title = doc.createElement('h2');
  title.id = 'friend-award-detail-title';
  title.className = 'friend-award-detail-title';
  title.textContent = payload.title;

  const closeBtn = doc.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn btn-secondary friend-award-detail-close';
  closeBtn.textContent = t('friendAwards.detailClose');

  const body = doc.createElement('div');
  body.className = 'friend-award-detail-body';
  if (payload.kind === 'hall') {
    if (payload.description.trim()) {
      body.appendChild(row(doc, 'friendAwards.detailDescription', payload.description.trim()));
    }
    if (payload.recipientName) {
      body.appendChild(row(doc, 'friendAwards.detailRecipient', payload.recipientName));
    }
    if (payload.giverName) {
      body.appendChild(row(doc, 'friendAwards.detailGiver', payload.giverName));
    }
    if (payload.createdAt && payload.createdAt > 0) {
      body.appendChild(
        row(
          doc,
          'friendAwards.detailDate',
          formatDateTime(payload.createdAt, { dateStyle: 'medium' }),
        ),
      );
    }
  } else {
    if (payload.description.trim()) {
      body.appendChild(row(doc, 'friendAwards.detailDescription', payload.description.trim()));
    }
    body.appendChild(
      row(
        doc,
        'friendAwards.detailAuthor',
        t('friendAwards.catalogAuthor', { name: payload.authorName }),
      ),
    );
    body.appendChild(
      row(
        doc,
        'friendAwards.detailSlots',
        customAwardSlotsLabel({
          maxGrants: payload.maxGrants,
          grantsUsed: payload.grantsUsed,
          exhausted: payload.exhausted,
        }),
      ),
    );
    if (payload.recipients && payload.recipients.length > 0) {
      body.appendChild(row(doc, 'friendAwards.detailRecipient', payload.recipients.join(', ')));
    }
  }

  const onClose = (): void => closeFriendAwardDetailDialog();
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

  const actions = doc.createElement('div');
  actions.className = 'friend-award-detail-actions';
  const tplDelete = options?.templateDelete;
  if (tplDelete) {
    let confirming = false;
    const delBtn = doc.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-danger';
    delBtn.dataset.faTemplateDelete = '1';
    const syncDeleteLabel = (): void => {
      if (tplDelete.grantsUsed > 0) {
        delBtn.disabled = true;
        delBtn.textContent = t('hudChrome.customAward.templatesDelete');
        delBtn.title = t('hudChrome.customAward.templatesDeleteLocked');
        return;
      }
      delBtn.disabled = false;
      delBtn.textContent = t(
        confirming
          ? 'hudChrome.customAward.templatesConfirmDelete'
          : 'hudChrome.customAward.templatesDelete',
      );
      delBtn.setAttribute(
        'aria-label',
        t(
          confirming
            ? 'hudChrome.customAward.templatesConfirmDeleteAria'
            : 'hudChrome.customAward.templatesDeleteAria',
          { title: payload.title },
        ),
      );
    };
    syncDeleteLabel();
    delBtn.addEventListener('click', () => {
      if (tplDelete.grantsUsed > 0) return;
      if (!confirming) {
        confirming = true;
        syncDeleteLabel();
        return;
      }
      void tplDelete.onDelete().then((ok) => {
        if (ok) onClose();
        else {
          confirming = false;
          syncDeleteLabel();
        }
      });
    });
    actions.append(delBtn);
  }
  actions.append(closeBtn);

  const art = createFriendAwardArt(doc, payload, 'detail', soundBase);
  if (art) card.append(title, art, body, actions);
  else card.append(title, body, actions);
  backdrop.append(card);
  doc.body.append(backdrop);
  open = true;
  closeBtn.focus();
}

export function findHallAwardDetail(
  entries: readonly import('../world_api/friend_awards_hall').FriendAwardsHallEntry[],
  awardId: number,
): FriendAwardHallDetail | null {
  for (const entry of entries) {
    for (const a of entry.awards) {
      if (a.id === awardId) {
        return {
          kind: 'hall',
          id: a.id,
          title: a.title,
          description: a.description ?? '',
          recipientName: a.recipientName,
          giverName: a.giverName,
          createdAt: a.createdAt,
          ...(a.alertSoundUrl ? { alertSoundUrl: a.alertSoundUrl } : {}),
          ...(a.imageUrl ? { imageUrl: a.imageUrl } : {}),
        };
      }
    }
  }
  return null;
}

export function wireFriendAwardHallClicks(
  root: HTMLElement,
  entries: readonly import('../world_api/friend_awards_hall').FriendAwardsHallEntry[],
  soundBase = '',
): void {
  root.addEventListener('click', (ev) => {
    const target = ev.target;
    if (!(target instanceof Element)) return;
    const btn = target.closest<HTMLElement>('[data-fa-award-id]');
    if (!btn || !root.contains(btn)) return;
    const raw = btn.dataset.faAwardId;
    const id = raw ? Number(raw) : Number.NaN;
    if (!Number.isInteger(id) || id <= 0) return;
    const detail = findHallAwardDetail(entries, id);
    if (detail) openFriendAwardDetailDialog(detail, soundBase);
  });
}

export function wireFriendAwardCatalogClicks(
  root: HTMLElement,
  byId: ReadonlyMap<number, FriendAwardCatalogDetail>,
  soundBase = '',
): void {
  root.addEventListener('click', (ev) => {
    const target = ev.target;
    if (!(target instanceof Element)) return;
    const card = target.closest<HTMLElement>('[data-catalog-id]');
    if (!card || !root.contains(card)) return;
    const raw = card.dataset.catalogId;
    const id = raw ? Number(raw) : Number.NaN;
    const detail = Number.isInteger(id) ? byId.get(id) : undefined;
    if (detail) openFriendAwardDetailDialog(detail, soundBase);
  });
}
