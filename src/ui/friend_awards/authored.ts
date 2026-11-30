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
import {
  buildRecipientCheckboxPicker,
  labeledControl,
  labeledInput,
} from '../custom_award_form_fields';
import {
  isFriendAwardSoundPickPending,
  markFriendAwardIssueSoundControl,
  patchTemplateSoundPickIndicators,
  setFriendAwardIssueControlPending,
  templateSoundPickUiBehind,
  wrapCustomAwardIssueControl,
} from '../custom_award_sound_pick_status';
import { buildCustomAwardVisibilityField } from '../custom_award_visibility_field';
import { esc } from '../esc';
import { openFriendAwardDetailDialog } from '../friend_award_detail_dialog';
import { formatFriendAwardRecipientList } from '../friend_award_recipient_list';
import { t } from '../i18n';
import { swapFriendAwardArt } from './art_swap';
import { authoredCardDetailBlockedTarget } from './authored_card_interaction';
import { templateAuthoredListCardHtml, templateDetail } from './catalog_cards';
import { catalogSoundBadgeHtml, templateSoundBadgeHtml } from './catalog_sound_state_core';
import type { FriendAwardsHubHost, FriendAwardsSession } from './host';
import { elementShowing, startPendingPoll } from './pending_poll';
import type { PendingPoll } from './pending_poll_core';

const SOUND_POLL_MS = 2500;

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
  private confirmingDeleteId: number | null = null;
  private disposed = false;

  constructor(
    private readonly panel: HTMLElement,
    private readonly host: FriendAwardsHubHost,
    private readonly session: FriendAwardsSession,
  ) {
    this.doc = panel.ownerDocument;
    this.listHost = this.doc.createElement('div');
    this.listHost.className = 'fa-authored-list';
    this.bindListActions();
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

  private setStatus(key: StatusKey, params?: Parameters<typeof t>[1]): void {
    this.status.textContent = params !== undefined ? t(key, params) : t(key);
  }

  /** One listener for Edit toggles; survives an Issue re-wrap on the same card. */
  private bindListActions(): void {
    this.listHost.addEventListener('click', (ev) => {
      const t = ev.target;
      if (!(t instanceof Element)) return;
      const editBtn = t.closest<HTMLButtonElement>('[data-fa-action="edit"]');
      if (!editBtn || !this.listHost.contains(editBtn)) return;
      ev.stopPropagation();
      const panel = editBtn
        .closest('[data-template-id]')
        ?.querySelector<HTMLElement>('.fa-authored-edit');
      if (!panel) return;
      panel.hidden = !panel.hidden;
    });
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
          void this.mergeTemplateList();
        });
    });
    const deleteHint = hint(doc);
    deleteHint.textContent = t('hudChrome.customAward.templatesDeleteHint');
    section.append(
      head,
      labeledInput(doc, 'hudChrome.customAward.templatesTitleField', title),
      labeledInput(doc, 'hudChrome.customAward.templatesDescField', desc),
      labeledControl(doc, 'hudChrome.customAward.templatesDefaultVisibilityField', visField),
      hint(doc),
      labeledInput(doc, 'hudChrome.customAward.templatesMaxEarnersLabel', max),
      deleteHint,
      createBtn,
    );
    return section;
  }

  // ----- saved list -------------------------------------------------------

  private captureOpenEditIds(): Set<number> {
    const open = new Set<number>();
    for (const panel of this.listHost.querySelectorAll<HTMLElement>(
      '.fa-authored-edit:not([hidden])',
    )) {
      const card = panel.closest('[data-template-id]');
      const id = Number(card?.getAttribute('data-template-id'));
      if (Number.isFinite(id)) open.add(id);
    }
    return open;
  }

  private restoreOpenEditPanels(ids: ReadonlySet<number>): void {
    for (const id of ids) {
      const card = this.listHost.querySelector(`[data-template-id="${id}"]`);
      const panel = card?.querySelector<HTMLElement>('.fa-authored-edit');
      if (panel) panel.hidden = false;
    }
  }

  /** Add new cards in place so an existing Edit panel on another award is not torn down. */
  private async mergeTemplateList(rowsIn?: readonly CustomAwardTemplateView[]): Promise<void> {
    const rows = rowsIn ?? (await this.templates.list());
    if (this.disposed) return;
    if (!rows || rows.length === 0) {
      this.latestRows.clear();
      this.syncPoll([]);
      this.listHost.innerHTML = `<div class="fa-empty">${esc(t('hudChrome.customAward.templatesEmpty'))}</div>`;
      return;
    }
    let catalog = this.listHost.querySelector('.fa-catalog');
    if (!catalog) {
      catalog = this.doc.createElement('div');
      catalog.className = 'fa-catalog';
      this.listHost.replaceChildren(catalog);
    }
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const el of [...catalog.querySelectorAll('[data-template-id]')]) {
      const id = Number(el.getAttribute('data-template-id'));
      if (!byId.has(id)) el.remove();
    }
    const existingIds = new Set(
      [...catalog.querySelectorAll('[data-template-id]')].map((el) =>
        Number(el.getAttribute('data-template-id')),
      ),
    );
    for (const row of rows) {
      this.latestRows.set(row.id, row);
      if (existingIds.has(row.id)) {
        patchTemplateSoundPickIndicators(this.listHost, [row]);
        this.patchSoundBadges([row]);
        this.patchArt([row]);
        continue;
      }
      const tpl = this.doc.createElement('template');
      tpl.innerHTML = templateAuthoredListCardHtml(row, {
        confirmingDelete: this.confirmingDeleteId === row.id,
      });
      const card = tpl.content.firstElementChild;
      if (!card) continue;
      catalog.prepend(card);
      this.wireCard(card, row);
    }
    this.syncPoll(rows);
  }

  private async paintList(rowsIn?: readonly CustomAwardTemplateView[]): Promise<void> {
    const rows = rowsIn ?? (await this.templates.list());
    if (this.disposed) return;
    if (!rows || rows.length === 0) {
      this.latestRows.clear();
      this.syncPoll([]);
      this.listHost.innerHTML = `<div class="fa-empty">${esc(t('hudChrome.customAward.templatesEmpty'))}</div>`;
      return;
    }
    const openEdits = this.captureOpenEditIds();
    this.listHost.innerHTML = `<div class="fa-catalog">${rows
      .map((row) =>
        templateAuthoredListCardHtml(row, {
          confirmingDelete: this.confirmingDeleteId === row.id,
        }),
      )
      .join('')}</div>`;
    this.latestRows.clear();
    for (const row of rows) {
      this.latestRows.set(row.id, row);
      const card = this.listHost.querySelector(`[data-template-id="${row.id}"]`);
      if (card) this.wireCard(card, row);
    }
    this.restoreOpenEditPanels(openEdits);
    this.syncPoll(rows);
  }

  private wireCard(card: Element, row: CustomAwardTemplateView): void {
    const open = (): void =>
      openFriendAwardDetailDialog(
        templateDetail(this.latestRows.get(row.id) ?? row, this.session.giverName),
        this.host.soundBase,
        {
          templateDelete: {
            grantsUsed: (this.latestRows.get(row.id) ?? row).grantsUsed,
            onDelete: () => this.deleteTemplate(row.id),
          },
        },
      );
    card.addEventListener('click', (ev) => {
      if (authoredCardDetailBlockedTarget(ev.target)) return;
      open();
    });
    card.addEventListener('keydown', (ev) => {
      if (!(ev instanceof KeyboardEvent)) return;
      if (authoredCardDetailBlockedTarget(ev.target)) return;
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      ev.preventDefault();
      open();
    });
    const actions =
      card.querySelector('.fa-authored-actions') ??
      (() => {
        const el = this.doc.createElement('div');
        el.className = 'fa-authored-actions';
        card.append(el);
        return el;
      })();
    const issueBtn = actions.querySelector<HTMLButtonElement>('[data-fa-action="issue"]');
    const deleteBtn = actions.querySelector<HTMLButtonElement>('[data-fa-action="delete"]');
    const editBtn = actions.querySelector<HTMLButtonElement>('[data-fa-action="edit"]');
    // Wire Edit / Delete before Issue so a sound-wrap throw cannot skip editor listeners.
    if (deleteBtn) this.wireDeleteButton(deleteBtn, row);
    else actions.append(this.deleteControls(row).button);
    const edit = this.editControls(row, editBtn ?? undefined);
    const issue = this.issueControls(row, issueBtn ?? undefined);
    if (!issueBtn) {
      actions.prepend(issue.button);
    }
    if (!editBtn) actions.append(edit.button);
    actions.append(issue.panel, edit.panel);
  }

  private async deleteTemplate(templateId: number): Promise<boolean> {
    const outcome = await this.templates.delete(templateId);
    this.setStatus(
      outcome === 'ok'
        ? 'hudChrome.customAward.templatesDeleted'
        : outcome === 'locked'
          ? 'hudChrome.customAward.templatesDeleteLocked'
          : 'hudChrome.customAward.actionFailed',
    );
    if (outcome !== 'ok') return false;
    this.confirmingDeleteId = null;
    await this.paintList();
    return true;
  }

  private deleteControls(row: CustomAwardTemplateView): { button: HTMLButtonElement } {
    const doc = this.doc;
    const delBtn = button(doc, 'btn btn-danger', 'hudChrome.customAward.templatesDelete');
    delBtn.dataset.faTemplateDelete = '1';
    delBtn.dataset.faAction = 'delete';
    this.wireDeleteButton(delBtn, row);
    return { button: delBtn };
  }

  private wireDeleteButton(delBtn: HTMLButtonElement, row: CustomAwardTemplateView): void {
    const confirming = this.confirmingDeleteId === row.id;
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
        { title: row.title },
      ),
    );
    if (row.grantsUsed > 0) {
      delBtn.disabled = true;
      delBtn.title = t('hudChrome.customAward.templatesDeleteLocked');
      return;
    }
    delBtn.disabled = false;
    delBtn.title = '';
    const fresh = delBtn.cloneNode(true) as HTMLButtonElement;
    delBtn.replaceWith(fresh);
    fresh.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (this.confirmingDeleteId !== row.id) {
        this.confirmingDeleteId = row.id;
        void this.paintList();
        return;
      }
      this.confirmingDeleteId = null;
      void this.deleteTemplate(row.id).then((ok) => {
        if (!ok) this.confirmingDeleteId = row.id;
      });
    });
  }

  private issueControls(
    row: CustomAwardTemplateView,
    existing?: HTMLButtonElement,
  ): { button: HTMLButtonElement; panel: HTMLElement } {
    const doc = this.doc;
    const issueBtn =
      existing ?? button(doc, 'btn btn-primary', 'hudChrome.customAward.templatesIssue');
    issueBtn.dataset.faAction = 'issue';
    markFriendAwardIssueSoundControl(issueBtn);
    const liveRow = (): CustomAwardTemplateView => this.latestRows.get(row.id) ?? row;
    const soundIsPending = (): boolean => isFriendAwardSoundPickPending(liveRow().alertSoundStatus);
    const applySoundGate = (): void => {
      const pending = soundIsPending();
      setFriendAwardIssueControlPending(doc, issueBtn, pending);
    };
    applySoundGate();
    const panel = doc.createElement('div');
    panel.className = 'fa-issue-panel';
    panel.hidden = true;
    let picker = buildRecipientCheckboxPicker(doc, []);
    const sendBtn = button(doc, 'btn btn-primary', 'hudChrome.customAward.templatesSend');
    sendBtn.dataset.faAction = 'send';
    markFriendAwardIssueSoundControl(sendBtn);
    const fillPanel = (): void => {
      const pending = soundIsPending();
      panel.replaceChildren(picker.root, wrapCustomAwardIssueControl(doc, sendBtn, pending));
    };
    fillPanel();
    issueBtn.addEventListener('click', () => {
      applySoundGate();
      if (soundIsPending()) return;
      const opening = panel.hidden;
      panel.hidden = !opening;
      if (!opening) return;
      void (async () => {
        const names = (await this.templates.listRecipientNames()) ?? [];
        picker = buildRecipientCheckboxPicker(doc, names);
        fillPanel();
        picker.focus();
      })();
    });
    sendBtn.addEventListener('click', () => {
      if (soundIsPending()) return;
      const selected = picker.selected();
      if (selected.length === 0) {
        this.setStatus('hudChrome.customAward.templatesRecipientRequired');
        return;
      }
      void this.templates.issueMany(row.id, selected).then((batch) => {
        const issuedNames = batch.issued.map((e) => e.recipientName).filter(Boolean);
        if (issuedNames.length === 0) {
          const outcome = batch.failed[0]?.outcome ?? 'failed';
          this.setStatus(
            outcome === 'exhausted'
              ? 'hudChrome.customAward.exhausted'
              : outcome === 'capped'
                ? 'hudChrome.customAward.templatesDailyCap'
                : 'hudChrome.customAward.actionFailed',
          );
          return;
        }
        const namesLabel = formatFriendAwardRecipientList(issuedNames);
        if (batch.failed.length > 0) {
          const failedLabel = formatFriendAwardRecipientList(
            batch.failed.map((f) => f.recipientName).filter(Boolean),
          );
          this.setStatus('hudChrome.customAward.templatesIssuePartial', {
            names: namesLabel,
            failed: failedLabel,
          });
        } else {
          this.setStatus('hudChrome.customAward.sent', { title: row.title, name: namesLabel });
        }
        picker.reset();
        panel.hidden = true;
        this.host.onIssued({
          recipientName: namesLabel,
          recipientNames: issuedNames,
          title: row.title,
          description: row.description,
          giverName: this.session.giverName,
          ...(batch.issued[0]?.reveal ? { reveal: batch.issued[0].reveal } : {}),
        });
        void this.paintList();
      });
    });
    return { button: issueBtn, panel };
  }

  private editControls(
    row: CustomAwardTemplateView,
    existing?: HTMLButtonElement,
  ): {
    button: HTMLButtonElement;
    panel: HTMLElement;
  } {
    const doc = this.doc;
    const editBtn =
      existing ?? button(doc, 'btn btn-secondary', 'hudChrome.customAward.templatesEdit');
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
    // Edit open/close: listHost delegation (bindListActions) so Issue re-wrap cannot skip wiring.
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
    if (this.disposed) return;
    const patchRoot = this.listHost;
    for (const row of rows) this.latestRows.set(row.id, row);
    if (patchRoot.isConnected) {
      patchTemplateSoundPickIndicators(patchRoot, rows);
      this.patchSoundBadges(rows);
    }
    const serverWaiting = rows.some(awaitingAssets);
    const uiWaiting = patchRoot.isConnected && templateSoundPickUiBehind(patchRoot, rows);
    if (!serverWaiting && !uiWaiting) {
      this.stopPoll();
      return;
    }
    // Retries failed reads, pauses while hidden, wakes when the page regains focus; it rests
    // (and a nudge resumes it) once no clip is picking.
    this.soundPoll ??= startPendingPoll<readonly CustomAwardTemplateView[]>({
      intervalMs: SOUND_POLL_MS,
      read: () => this.templates.list(),
      apply: (next) => {
        for (const row of next) this.latestRows.set(row.id, row);
        if (patchRoot.isConnected) {
          patchTemplateSoundPickIndicators(patchRoot, next);
          this.patchSoundBadges(next);
          this.patchArt(next);
        }
        return next.some(awaitingAssets) || templateSoundPickUiBehind(patchRoot, next);
      },
      alive: () => !this.disposed,
      canRead: () => !this.disposed && patchRoot.isConnected && elementShowing(this.panel),
    });
    if (!this.soundPoll.running) this.soundPoll.start();
    this.soundPoll.nudge();
  }

  /** If the sound gate unwrap dropped Issue from the card, graft a wired control back in. */
  private repairIssueAction(card: Element, row: CustomAwardTemplateView): void {
    if (isFriendAwardSoundPickPending(row.alertSoundStatus)) return;
    const actions = card.querySelector('.fa-authored-actions');
    if (!actions) return;
    const issue = actions.querySelector<HTMLButtonElement>('[data-fa-action="issue"]');
    if (issue) {
      setFriendAwardIssueControlPending(this.doc, issue, false);
      return;
    }
    const wired = this.issueControls(row);
    actions.insertBefore(wired.button, actions.firstChild);
    if (actions.querySelector('.fa-issue-panel')) {
      wired.panel.remove();
    } else {
      actions.append(wired.panel);
    }
  }

  private patchSoundBadges(rows: readonly CustomAwardTemplateView[]): void {
    if (!this.listHost.isConnected) return;
    for (const row of rows) {
      const card = this.listHost.querySelector<HTMLElement>(`[data-template-id="${row.id}"]`);
      if (!card) continue;
      const pending = isFriendAwardSoundPickPending(row.alertSoundStatus);
      const badge = card.querySelector<HTMLElement>('[data-fa-sound]');
      if (pending) {
        if (!badge) {
          const tpl = this.doc.createElement('template');
          tpl.innerHTML = templateSoundBadgeHtml(row);
          const el = tpl.content.firstElementChild;
          if (el) card.querySelector('.fa-authored-actions')?.before(el);
        }
        continue;
      }
      if (!badge) {
        const issue = card.querySelector<HTMLButtonElement>('[data-fa-action="issue"]');
        if (issue) setFriendAwardIssueControlPending(this.doc, issue, pending);
        continue;
      }
      if (row.alertSoundStatus === 'ready' && row.alertSoundUrl) {
        const tpl = this.doc.createElement('template');
        tpl.innerHTML = catalogSoundBadgeHtml('ready');
        const el = tpl.content.firstElementChild;
        if (el) badge.replaceWith(el);
      } else {
        badge.remove();
      }
      const issue = card.querySelector<HTMLButtonElement>('[data-fa-action="issue"]');
      if (issue) setFriendAwardIssueControlPending(this.doc, issue, pending);
      if (!pending) this.repairIssueAction(card, row);
    }
  }

  /** Swap a card's crest placeholder for its art once stored (in place, no repaint). */
  private patchArt(rows: readonly CustomAwardTemplateView[]): void {
    if (!this.listHost.isConnected) return;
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
