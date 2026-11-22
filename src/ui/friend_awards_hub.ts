// Friend Awards homepage hub: browse, my creations, earned, given, and hall.

import { customAwardTemplatesClient } from '../net/custom_award_templates_client';
import { customAwardsClient } from '../net/custom_awards_client';
import { fetchCustomAwardCatalog } from '../net/custom_award_catalog_client';
import { fetchCustomAwardInbox } from '../net/custom_award_inbox_client';
import type { Api } from '../net/online';
import type { CustomAwardGivenView, CustomAwardTemplateView } from '../world_api/deeds';
import { loadFriendAwardsInto } from './friend_awards_board';
import { fetchCustomAwardRecipients } from '../net/custom_award_recipients_client';
import { buildRecipientPicker, labeledControl, labeledInput } from './custom_award_form_fields';
import { customAwardSlotsLabel } from './custom_award_slots_label';
import { esc } from './esc';
import { formatDateTime, t } from './i18n';
import { celebrateCustomAwardOnShell } from './custom_award_shell_reveal';
import { pokeCustomAwardHomeInbox, pokeCustomAwardRealmActivity } from './custom_award_notify_poke';

export type FriendAwardsTab = 'browse' | 'authored' | 'earned' | 'given' | 'hall';

let hubCharacterId: number | null = null;
let hubGiverName = '';

function panel(id: string): HTMLElement | null {
  return document.getElementById(id);
}

function setTab(tab: FriendAwardsTab): void {
  const tabs: FriendAwardsTab[] = ['browse', 'authored', 'earned', 'given', 'hall'];
  for (const key of tabs) {
    panel(`fa-panel-${key}`)?.toggleAttribute('hidden', key !== tab);
    const btn = document.getElementById(`fa-tab-${key}`);
    btn?.setAttribute('aria-selected', String(key === tab));
    btn?.setAttribute('tabindex', key === tab ? '0' : '-1');
  }
}

function templatesClient(api: Api, characterId: number) {
  return customAwardTemplatesClient(() => ({
    base: api.base,
    token: api.token ?? '',
    characterId,
  }));
}

function catalogCardHtml(entry: import('../world_api/deeds').CustomAwardCatalogEntry): string {
  return (
    `<article class="fa-catalog-card">` +
    `<h3 class="fa-catalog-title">${esc(entry.title)}</h3>` +
    (entry.description ? `<p class="fa-catalog-desc">${esc(entry.description)}</p>` : '') +
    `<p class="fa-catalog-meta">${esc(t('friendAwards.catalogAuthor', { name: entry.authorName }))}</p>` +
    `<p class="fa-catalog-slots">${esc(customAwardSlotsLabel(entry))}</p>` +
    `</article>`
  );
}

async function loadBrowse(api: Api): Promise<void> {
  const host = panel('fa-panel-browse');
  if (!host) return;
  host.innerHTML = `<div class="fa-loading">${esc(t('friendAwards.catalogLoading'))}</div>`;
  const entries = await fetchCustomAwardCatalog(api.base);
  if (!entries) {
    host.innerHTML = `<div class="fa-error">${esc(t('game.leaderboard.retry'))}</div>`;
    return;
  }
  if (entries.length === 0) {
    host.innerHTML = `<div class="fa-empty">${esc(t('friendAwards.catalogEmpty'))}</div>`;
    return;
  }
  host.innerHTML = `<div class="fa-catalog">${entries.map(catalogCardHtml).join('')}</div>`;
}

function templateCardHtml(row: CustomAwardTemplateView): string {
  return (
    `<article class="fa-catalog-card" data-template-id="${row.id}">` +
    `<h3 class="fa-catalog-title">${esc(row.title)}</h3>` +
    (row.description ? `<p class="fa-catalog-desc">${esc(row.description)}</p>` : '') +
    `<p class="fa-catalog-slots">${esc(customAwardSlotsLabel(row))}</p>` +
  `<p class="fa-catalog-meta">${row.isPublic ? esc(t('friendAwards.catalogPublicYes')) : esc(t('friendAwards.catalogPublicNo'))}</p>` +
    `</article>`
  );
}

async function loadAuthored(api: Api): Promise<void> {
  const host = panel('fa-panel-authored');
  if (!host) return;
  if (!api.token) {
    host.innerHTML = `<div class="fa-empty">${esc(t('friendAwards.loginToCreate'))}</div>`;
    return;
  }
  host.innerHTML = `<div class="fa-loading">${esc(t('friendAwards.mineLoading'))}</div>`;
  const doc = host.ownerDocument;
  const wrap = doc.createElement('div');
  wrap.className = 'fa-create-form';
  const listHost = doc.createElement('div');
  listHost.className = 'fa-authored-list';
  const status = doc.createElement('div');
  status.className = 'fa-create-status';
  status.setAttribute('role', 'status');
  const newTitle = doc.createElement('input');
  newTitle.type = 'text';
  newTitle.className = 'fa-create-input';
  const newDesc = doc.createElement('textarea');
  newDesc.className = 'fa-create-input';
  newDesc.rows = 3;
  const pubBox = doc.createElement('input');
  pubBox.type = 'checkbox';
  const pubRow = doc.createElement('label');
  pubRow.className = 'custom-award-check-row';
  pubRow.append(pubBox, doc.createTextNode(` ${t('hudChrome.customAward.templatesPublicLabel')}`));
  const max = doc.createElement('input');
  max.type = 'number';
  max.min = '1';
  max.className = 'fa-create-input custom-award-field-control';
  const createBtn = doc.createElement('button');
  createBtn.type = 'button';
  createBtn.className = 'btn btn-secondary';
  createBtn.textContent = t('hudChrome.customAward.templatesNew');
  const sectionNew = doc.createElement('section');
  sectionNew.className = 'fa-authored-new';
  const headNew = doc.createElement('h3');
  headNew.className = 'fa-authored-head';
  headNew.textContent = t('friendAwards.tabAuthored');
  sectionNew.append(
    headNew,
    labeledInput(doc, 'hudChrome.customAward.templatesTitleField', newTitle),
    labeledInput(doc, 'hudChrome.customAward.templatesDescField', newDesc),
    labeledInput(doc, 'hudChrome.customAward.templatesMaxEarnersLabel', max),
    labeledControl(doc, 'hudChrome.customAward.templatesTogglePublic', pubRow),
    createBtn,
  );
  wrap.append(sectionNew, listHost, status);
  host.replaceChildren(wrap);

  const paintList = async () => {
    const cid = hubCharacterId;
    if (!cid) return;
    const rows = await templatesClient(api, cid).list();
    if (!rows || rows.length === 0) {
      listHost.innerHTML = `<div class="fa-empty">${esc(t('hudChrome.customAward.templatesEmpty'))}</div>`;
      return;
    }
    listHost.innerHTML = `<div class="fa-catalog">${rows.map(templateCardHtml).join('')}</div>`;
    for (const row of rows) {
      const card = listHost.querySelector(`[data-template-id="${row.id}"]`);
      if (!card) continue;
      const actions = doc.createElement('div');
      actions.className = 'fa-authored-actions';
      const issueBtn = doc.createElement('button');
      issueBtn.type = 'button';
      issueBtn.className = 'btn btn-primary';
      issueBtn.textContent = t('hudChrome.customAward.templatesIssue');
      const editBtn = doc.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-secondary';
      editBtn.textContent = t('hudChrome.customAward.templatesEdit');
      const issuePanel = doc.createElement('div');
      issuePanel.className = 'fa-issue-panel';
      issuePanel.hidden = true;
      let recipientPicker = buildRecipientPicker(doc, []);
      const sendBtn = doc.createElement('button');
      sendBtn.type = 'button';
      sendBtn.className = 'btn btn-primary';
      sendBtn.textContent = t('hudChrome.customAward.templatesSend');
      issuePanel.append(recipientPicker.root, sendBtn);
      issueBtn.addEventListener('click', () => {
        const opening = issuePanel.hidden;
        issuePanel.hidden = !opening;
        if (!opening) return;
        void (async () => {
          const names = api.token
            ? await fetchCustomAwardRecipients(api.base, api.token)
            : [];
          recipientPicker = buildRecipientPicker(doc, names);
          issuePanel.replaceChildren(recipientPicker.root, sendBtn);
          recipientPicker.focus();
        })();
      });
      sendBtn.addEventListener('click', () => {
        const name = recipientPicker.value();
        if (!name) return;
        void templatesClient(api, cid).issue(row.id, name).then((outcome) => {
          status.textContent =
            outcome === 'ok'
              ? t('hudChrome.customAward.sent')
              : outcome === 'exhausted'
                ? t('hudChrome.customAward.exhausted')
                : t('hudChrome.customAward.actionFailed');
          if (outcome === 'ok') {
            celebrateCustomAwardOnShell(
              {
                recipientName: name,
                title: row.title,
                description: row.description,
                giverName: hubGiverName,
              },
              { isRecipient: false },
            );
            pokeCustomAwardRealmActivity();
            pokeCustomAwardHomeInbox();
          }
        });
      });
      const editPanel = doc.createElement('div');
      editPanel.className = 'fa-authored-edit';
      editPanel.hidden = true;
      const eTitle = doc.createElement('input');
      eTitle.type = 'text';
      eTitle.className = 'fa-create-input custom-award-field-control';
      eTitle.value = row.title;
      eTitle.disabled = row.grantsUsed > 0;
      const eDesc = doc.createElement('textarea');
      eDesc.className = 'fa-create-input custom-award-field-control';
      eDesc.rows = 3;
      eDesc.value = row.description;
      const eMax = doc.createElement('input');
      eMax.type = 'number';
      eMax.min = '1';
      eMax.className = 'fa-create-input custom-award-field-control';
      eMax.value = row.maxGrants !== null ? String(row.maxGrants) : '';
      const ePub = doc.createElement('input');
      ePub.type = 'checkbox';
      ePub.checked = row.isPublic;
      const ePubWrap = doc.createElement('label');
      ePubWrap.className = 'custom-award-check-row';
      ePubWrap.append(ePub, doc.createTextNode(` ${t('hudChrome.customAward.templatesPublicLabel')}`));
      const saveEdit = doc.createElement('button');
      saveEdit.type = 'button';
      saveEdit.className = 'btn btn-secondary';
      saveEdit.textContent = t('hudChrome.customAward.templatesSaveEdit');
      editBtn.addEventListener('click', () => {
        editPanel.hidden = !editPanel.hidden;
      });
      saveEdit.addEventListener('click', () => {
        const patch: import('../world_api/deeds').CustomAwardTemplatePatchOptions = {
          isPublic: ePub.checked,
          maxGrants: eMax.value.trim() === '' ? null : Number(eMax.value),
          description: eDesc.value.trim(),
        };
        if (!row.grantsUsed) patch.title = eTitle.value.trim();
        void templatesClient(api, cid).patch(row.id, patch).then((outcome) => {
          status.textContent =
            outcome === 'ok'
              ? t('hudChrome.customAward.templatesSaved')
              : outcome === 'locked'
                ? t('hudChrome.customAward.templatesTitleLocked')
                : t('hudChrome.customAward.actionFailed');
          if (outcome === 'ok') void paintList();
        });
      });
      editPanel.append(
        labeledInput(doc, 'hudChrome.customAward.templatesTitleField', eTitle),
        labeledInput(doc, 'hudChrome.customAward.templatesDescField', eDesc),
        labeledInput(doc, 'hudChrome.customAward.templatesMaxEarnersLabel', eMax),
        labeledControl(doc, 'hudChrome.customAward.templatesTogglePublic', ePubWrap),
        saveEdit,
      );
      actions.append(issueBtn, issuePanel, editBtn, editPanel);
      card.append(actions);
    }
  };

  createBtn.addEventListener('click', () => {
    const cid = hubCharacterId;
    if (!cid || !newTitle.value.trim()) return;
    const maxParsed = max.value.trim() === '' ? null : Number(max.value);
    void templatesClient(api, cid)
      .create(newTitle.value.trim(), newDesc.value.trim(), {
        isPublic: pubBox.checked,
        maxGrants: maxParsed,
      })
      .then((outcome) => {
        status.textContent =
          outcome === 'ok'
            ? t('hudChrome.customAward.templatesSaved')
            : t('hudChrome.customAward.actionFailed');
        if (outcome === 'ok') {
          newTitle.value = '';
          newDesc.value = '';
          void paintList();
        }
      });
  });

  const chars = await api.characters();
  if (chars.length === 0) {
    host.innerHTML = `<div class="fa-empty">${esc(t('friendAwards.loginToCreate'))}</div>`;
    return;
  }
  hubCharacterId = chars[0].id;
  hubGiverName = chars[0].name;
  await paintList();
}

async function loadEarned(api: Api): Promise<void> {
  const host = panel('fa-panel-earned');
  if (!host) return;
  if (!api.token) {
    host.innerHTML = `<div class="fa-empty">${esc(t('friendAwards.loginToCreate'))}</div>`;
    return;
  }
  host.innerHTML = `<div class="fa-loading">${esc(t('friendAwards.mineLoading'))}</div>`;
  const rows = await fetchCustomAwardInbox(api.token, api.base, 0);
  if (!rows) {
    host.innerHTML = `<div class="fa-error">${esc(t('game.leaderboard.retry'))}</div>`;
    return;
  }
  if (rows.length === 0) {
    host.innerHTML = `<div class="fa-empty">${esc(t('friendAwards.mineEmpty'))}</div>`;
    return;
  }
  const sorted = [...rows].sort((a, b) => b.createdAt - a.createdAt);
  host.innerHTML =
    `<div class="fa-mine-list">` +
    sorted
      .map(
        (row) =>
          `<div class="fa-mine-row">` +
          esc(
            t('friendAwards.mineRow', {
              title: row.title,
              character: row.recipientName,
              giver: row.giverName,
            }),
          ) +
          ` <span class="fa-mine-date">${esc(formatDateTime(row.createdAt))}</span>` +
          `</div>`,
      )
      .join('') +
    `</div>`;
}

async function fetchAllGiven(api: Api): Promise<CustomAwardGivenView[]> {
  if (!api.token) return [];
  const chars = await api.characters();
  const anchor = chars[0]?.id ?? 0;
  const rows = await customAwardsClient(() => ({
    base: api.base,
    token: api.token ?? '',
    characterId: anchor,
  })).listGiven();
  return rows ? [...rows].sort((a, b) => b.createdAt - a.createdAt) : [];
}

async function loadGiven(api: Api): Promise<void> {
  const host = panel('fa-panel-given');
  if (!host) return;
  if (!api.token) {
    host.innerHTML = `<div class="fa-empty">${esc(t('friendAwards.loginToCreate'))}</div>`;
    return;
  }
  host.innerHTML = `<div class="fa-loading">${esc(t('friendAwards.mineLoading'))}</div>`;
  const rows = await fetchAllGiven(api);
  if (rows.length === 0) {
    host.innerHTML = `<div class="fa-empty">${esc(t('hudChrome.customAward.givenEmpty'))}</div>`;
    return;
  }
  host.innerHTML =
    `<div class="fa-mine-list">` +
    rows
      .map(
        (row) =>
          `<div class="fa-mine-row">` +
          esc(
            t('hudChrome.customAward.givenTo', {
              name: row.recipientName,
              date: formatDateTime(row.createdAt),
            }),
          ) +
          ` <strong>${esc(row.title)}</strong>` +
          `</div>`,
      )
      .join('') +
    `</div>`;
}

export function switchFriendAwardsTab(tab: FriendAwardsTab, api: Api): void {
  setTab(tab);
  if (tab === 'browse') void loadBrowse(api);
  if (tab === 'authored') void loadAuthored(api);
  if (tab === 'earned') void loadEarned(api);
  if (tab === 'given') void loadGiven(api);
  if (tab === 'hall') {
    void loadFriendAwardsInto(panel('fa-hall'), () => api.friendAwardsHall());
  }
}

export function wireFriendAwardsHub(api: Api): void {
  const tabs: FriendAwardsTab[] = ['browse', 'authored', 'earned', 'given', 'hall'];
  for (const tab of tabs) {
    document.getElementById(`fa-tab-${tab}`)?.addEventListener('click', () => {
      switchFriendAwardsTab(tab, api);
    });
  }
}

export async function openFriendAwardsHub(api: Api, tab: FriendAwardsTab = 'browse'): Promise<void> {
  wireFriendAwardsHub(api);
  switchFriendAwardsTab(tab, api);
}