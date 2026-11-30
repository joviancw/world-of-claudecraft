// My creations tab: create an award, then issue, edit and watch the title-picked
// alert clip for every saved award. Painted into a panel the hub owns; the
// returned disposer stops the clip-status poll when the tab is left.

import { catalogVisibilityIsListed } from '../../sim/custom_award_catalog_visibility';
import type { CustomAwardVisibility } from '../../sim/custom_award_visibility';
import type {
  CustomAwardTemplatePatchOptions,
  CustomAwardTemplatesSource,
  CustomAwardTemplateView,
} from '../../world_api/deeds';
import { catalogVisibilityLabelKey } from '../custom_award_catalog_visibility';
import { buildRecipientPicker, labeledControl, labeledInput } from '../custom_award_form_fields';
import {
  isFriendAwardSoundPickPending,
  markFriendAwardIssueSoundControl,
  patchTemplateSoundPickIndicators,
  wrapCustomAwardIssueControl,
} from '../custom_award_sound_pick_status';
import { buildCustomAwardVisibilityField } from '../custom_award_visibility_field';
import { esc } from '../esc';
import { openFriendAwardDetailDialog } from '../friend_award_detail_dialog';
import { t } from '../i18n';
import { swapFriendAwardArt } from './art_swap';
import { templateCardHtml, templateDetail } from './catalog_cards';
import type { FriendAwardsHubHost, FriendAwardsSession } from './host';
import { elementShowing, startPendingPoll } from './pending_poll';
import type { PendingPoll } from './pending_poll_core';

const SOUND_POLL_MS = 4000;

const soundPickPending = (row: CustomAwardTemplateView): boolean =>
  isFriendAwardSoundPickPending(row.alertSoundStatus);

/** Still settling: the clip is being picked or the award art is generating. */
const awaitingAssets = (row: CustomAwardTemplateView): boolean =>
  soundPickPending(row) || row.imagePending === true;

type StatusKey = Parameters<typeof t>[0];

function textInput(doc: Document, cls: string): HTMLInputElement {
  const el = doc.createElement('input');
  el.type = 'text';
  el.className = cls;
  return el;
}

function textArea(doc: Document, cls: string): HTMLTextAreaElement {
  const el = doc.createElement('textarea');
  el.className = cls;
  el.rows = 3;
  return el;
}

function numberInput(doc: Document, cls: string): HTMLInputElement {
  const el = doc.createElement('input');
  el.type = 'number';
  el.min = '1';
  el.className = cls;
  return el;
}

function button(doc: Document, cls: string, labelKey: StatusKey): HTMLButtonElement {
  const el = doc.createElement('button');
  el.type = 'button';
  el.className = cls;
  el.textContent = t(labelKey);
  return el;
}

function hint(doc: Document): HTMLParagraphElement {
  const el = doc.createElement('p');
  el.className = 'fa-create-hint';
  el.textContent = t('hudChrome.customAward.templatesDefaultVisibilityHint');
  return el;
}

function catalogVisibilityField(
  doc: Document,
  current: CustomAwardVisibility,
  titleForAria: string,
  onPick: (next: CustomAwardVisibility) => void,
): HTMLElement {
  return buildCustomAwardVisibilityField(
    doc,
    current,
    titleForAria,
    onPick,
    'hudChrome.customAward.templatesDefaultVisibilityField',
    catalogVisibilityLabelKey,
  );
}

class AuthoredPanel {
  private readonly doc: Document;
  private readonly listHost: HTMLElement;
  private readonly status: HTMLElement;
  private soundPoll: PendingPoll | null = null;
  private readonly latestRows = new Map<number, CustomAwardTemplateView>();
  private disposed = false;

  constructor(
    private readonly panel: HTMLElement,
    private readonly host: FriendAwardsHubHost,
    private readonly session: FriendAwardsSession,
  ) {
    this.doc = panel.ownerDocument;
    this.listHost = this.doc.createElement('div');
    this.listHost.className = 'fa-authored-list';
    this.status = this.doc.createElement('div');
    this.status.className = 'fa-create-status';
    this.status.setAttribute('role', 'status');
  }

  private get templates(): CustomAwardTemplatesSource {
    return this.session.templates;
  }

  async mount(): Promise<void> {
    const wrap = this.doc.createElement('div');
    wrap.className = 'fa-create-form';
    wrap.append(this.createSection(), this.listHost, this.status);
    this.panel.replaceChildren(wrap);
    await this.paintList();
  }

  dispose(): void {
    this.disposed = true;
    this.stopPoll();
  }

  private setStatus(key: StatusKey): void {
    this.status.textContent = t(key);
  }

  // ----- create form ------------------------------------------------------

  private createSection(): HTMLElement {
    const doc = this.doc;
    const section = doc.createElement('section');
    section.className = 'fa-authored-new';
    if (this.host.mountPortrait) {
      const portraitHost = doc.createElement('div');
      this.host.mountPortrait(portraitHost);
      section.append(portraitHost);
    }
    const head = doc.createElement('h3');
    head.className = 'fa-authored-head';
    head.textContent = t('friendAwards.tabAuthored');
    const title = textInput(doc, 'fa-create-input');
    const desc = textArea(doc, 'fa-create-input');
    const max = numberInput(doc, 'fa-create-input custom-award-field-control');
    let visibility: CustomAwardVisibility = 'secret';
    const visField = catalogVisibilityField(
      doc,
      visibility,
      t('hudChrome.customAward.templatesTitlePlaceholder'),
      (next) => {
        visibility = next;
      },
    );
    const createBtn = button(doc, 'btn btn-secondary', 'hudChrome.customAward.templatesNew');
    createBtn.addEventListener('click', () => {
      if (!title.value.trim()) return;
      void this.templates
        .create(title.value.trim(), desc.value.trim(), {
          isPublic: catalogVisibilityIsListed(visibility),
          maxGrants: max.value.trim() === '' ? null : Number(max.value),
          defaultVisibility: visibility,
        })
        .then((outcome) => {
          this.setStatus(
            outcome === 'ok'
              ? 'hudChrome.customAward.templatesSaved'
              : 'hudChrome.customAward.actionFailed',
          );
          if (outcome !== 'ok') return;
          title.value = '';
          desc.value = '';
          void this.paintList();
        });
    });
    section.append(
      head,
      labeledInput(doc, 'hudChrome.customAward.templatesTitleField', title),
      labeledInput(doc, 'hudChrome.customAward.templatesDescField', desc),
      labeledControl(doc, 'hudChrome.customAward.templatesDefaultVisibilityField', visField),
      hint(doc),
      labeledInput(doc, 'hudChrome.customAward.templatesMaxEarnersLabel', max),
      createBtn,
    );
    return section;
  }

  // ----- saved list -------------------------------------------------------

  private async paintList(rowsIn?: readonly CustomAwardTemplateView[]): Promise<void> {
    const rows = rowsIn ?? (await this.templates.list());
    if (this.disposed) return;
    if (!rows || rows.length === 0) {
      this.syncPoll([]);
      this.listHost.innerHTML = `<div class="fa-empty">${esc(t('hudChrome.customAward.templatesEmpty'))}</div>`;
      return;
    }
    this.listHost.innerHTML = `<div class="fa-catalog">${rows.map(templateCardHtml).join('')}</div>`;
    this.latestRows.clear();
    for (const row of rows) {
      this.latestRows.set(row.id, row);
      const card = this.listHost.querySelector(`[data-template-id="${row.id}"]`);
      if (card) this.wireCard(card, row);
    }
    this.syncPoll(rows);
  }

  private wireCard(card: Element, row: CustomAwardTemplateView): void {
    const open = (): void =>
      openFriendAwardDetailDialog(
        templateDetail(this.latestRows.get(row.id) ?? row, this.session.giverName),
        this.host.soundBase,
      );
    card.addEventListener('click', (ev) => {
      const target = ev.target;
      if (target instanceof Element && target.closest('button, input, textarea, select, label'))
        return;
      open();
    });
    card.addEventListener('keydown', (ev) => {
      if (!(ev instanceof KeyboardEvent)) return;
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      ev.preventDefault();
      open();
    });
    const actions = this.doc.createElement('div');
    actions.className = 'fa-authored-actions';
    const soundPending = isFriendAwardSoundPickPending(row.alertSoundStatus);
    const issue = this.issueControls(row, soundPending);
    const edit = this.editControls(row);
    actions.append(
      wrapCustomAwardIssueControl(this.doc, issue.button, soundPending),
      issue.panel,
      edit.button,
      edit.panel,
    );
    card.append(actions);
  }

  private issueControls(
    row: CustomAwardTemplateView,
    soundPending: boolean,
  ): { button: HTMLButtonElement; panel: HTMLElement } {
    const doc = this.doc;
    const issueBtn = button(doc, 'btn btn-primary', 'hudChrome.customAward.templatesIssue');
    markFriendAwardIssueSoundControl(issueBtn);
    if (soundPending) issueBtn.setAttribute('aria-busy', 'true');
    const panel = doc.createElement('div');
    panel.className = 'fa-issue-panel';
    panel.hidden = true;
    let picker = buildRecipientPicker(doc, []);
    const sendBtn = button(doc, 'btn btn-primary', 'hudChrome.customAward.templatesSend');
    markFriendAwardIssueSoundControl(sendBtn);
    const fillPanel = (): void =>
      panel.replaceChildren(picker.root, wrapCustomAwardIssueControl(doc, sendBtn, soundPending));
    fillPanel();
    issueBtn.addEventListener('click', () => {
      const opening = panel.hidden;
      panel.hidden = !opening;
      if (!opening) return;
      void (async () => {
        const names = (await this.templates.listRecipientNames()) ?? [];
        picker = buildRecipientPicker(doc, names);
        fillPanel();
        picker.focus();
      })();
    });
    sendBtn.addEventListener('click', () => {
      const name = picker.value();
      if (!name) return;
      void this.templates.issue(row.id, name).then((result) => {
        const outcome = result.outcome;
        this.setStatus(
          outcome === 'ok'
            ? 'hudChrome.customAward.sent'
            : outcome === 'exhausted'
              ? 'hudChrome.customAward.exhausted'
              : 'hudChrome.customAward.actionFailed',
        );
        if (outcome !== 'ok') return;
        this.host.onIssued({
          recipientName: name,
          title: row.title,
          description: row.description,
          giverName: this.session.giverName,
          ...(result.reveal ? { reveal: result.reveal } : {}),
        });
        void this.paintList();
      });
    });
    return { button: issueBtn, panel };
  }

  private editControls(row: CustomAwardTemplateView): {
    button: HTMLButtonElement;
    panel: HTMLElement;
  } {
    const doc = this.doc;
    const editBtn = button(doc, 'btn btn-secondary', 'hudChrome.customAward.templatesEdit');
    const panel = doc.createElement('div');
    panel.className = 'fa-authored-edit';
    panel.hidden = true;
    const title = textInput(doc, 'fa-create-input custom-award-field-control');
    title.value = row.title;
    title.disabled = row.grantsUsed > 0;
    const desc = textArea(doc, 'fa-create-input custom-award-field-control');
    desc.value = row.description;
    const max = numberInput(doc, 'fa-create-input custom-award-field-control');
    max.value = row.maxGrants !== null ? String(row.maxGrants) : '';
    let visibility: CustomAwardVisibility = row.defaultVisibility;
    const visField = catalogVisibilityField(doc, row.defaultVisibility, row.title, (next) => {
      visibility = next;
    });
    const saveBtn = button(doc, 'btn btn-secondary', 'hudChrome.customAward.templatesSaveEdit');
    editBtn.addEventListener('click', () => {
      panel.hidden = !panel.hidden;
    });
    saveBtn.addEventListener('click', () => {
      const patch: CustomAwardTemplatePatchOptions = {
        isPublic: catalogVisibilityIsListed(visibility),
        defaultVisibility: visibility,
        maxGrants: max.value.trim() === '' ? null : Number(max.value),
        description: desc.value.trim(),
      };
      if (!row.grantsUsed) patch.title = title.value.trim();
      void this.templates.patch(row.id, patch).then((outcome) => {
        this.setStatus(
          outcome === 'ok'
            ? 'hudChrome.customAward.templatesSaved'
            : outcome === 'locked'
              ? 'hudChrome.customAward.templatesTitleLocked'
              : 'hudChrome.customAward.actionFailed',
        );
        if (outcome === 'ok') void this.paintList();
      });
    });
    panel.append(
      labeledInput(doc, 'hudChrome.customAward.templatesTitleField', title),
      labeledInput(doc, 'hudChrome.customAward.templatesDescField', desc),
      labeledControl(doc, 'hudChrome.customAward.templatesDefaultVisibilityField', visField),
      hint(doc),
      labeledInput(doc, 'hudChrome.customAward.templatesMaxEarnersLabel', max),
      saveBtn,
    );
    return { button: editBtn, panel };
  }

  // ----- clip-status poll (in-place: never a full repaint) -----------------

  private syncPoll(rows: readonly CustomAwardTemplateView[]): void {
    if (this.disposed || !rows.some(awaitingAssets)) return;
    // Retries failed reads, pauses while hidden, wakes when the page regains focus; it rests
    // (and a nudge resumes it) once no clip is picking.
    this.soundPoll ??= startPendingPoll<readonly CustomAwardTemplateView[]>({
      intervalMs: SOUND_POLL_MS,
      read: () => this.templates.list(),
      apply: (rows) => {
        patchTemplateSoundPickIndicators(this.listHost, rows);
        this.patchArt(rows);
        return rows.some(awaitingAssets);
      },
      alive: () => !this.disposed,
      canRead: () => elementShowing(this.listHost),
    });
    this.soundPoll.start();
  }

  /** Swap a card's crest placeholder for its art once stored (in place, no repaint). */
  private patchArt(rows: readonly CustomAwardTemplateView[]): void {
    for (const row of rows) {
      this.latestRows.set(row.id, row);
      if (row.imagePending) continue;
      const card = this.listHost.querySelector<HTMLElement>(`[data-template-id="${row.id}"]`);
      if (card?.querySelector(':scope > [data-fa-art="pending"]')) {
        swapFriendAwardArt(card, row, 'card');
      }
    }
  }

  private stopPoll(): void {
    this.soundPoll?.stop();
    this.soundPoll = null;
  }
}

/** Paints the tab; resolves to a disposer (null when only a sign-in line was shown). */
export async function paintAuthored(
  panel: HTMLElement,
  host: FriendAwardsHubHost,
): Promise<(() => void) | null> {
  const session = host.signedIn() ? await host.session() : null;
  if (!session) {
    panel.innerHTML = `<div class="fa-empty">${esc(t('friendAwards.loginToCreate'))}</div>`;
    return null;
  }
  panel.innerHTML = `<div class="fa-loading">${esc(t('friendAwards.mineLoading'))}</div>`;
  const authored = new AuthoredPanel(panel, host, session);
  await authored.mount();
  return () => authored.dispose();
}
