// Earned and Given out tabs: the account's earned awards (each opens its detail
// and plays its clip) and the awards this giver handed out.

import { esc } from '../esc';
import {
  type FriendAwardHallDetail,
  openFriendAwardDetailDialog,
} from '../friend_award_detail_dialog';
import { formatDateTime, t } from '../i18n';
import type { FriendAwardsHubHost } from './host';

function signInLine(panel: HTMLElement): void {
  panel.innerHTML = `<div class="fa-empty">${esc(t('friendAwards.loginToCreate'))}</div>`;
}

export async function paintEarned(panel: HTMLElement, host: FriendAwardsHubHost): Promise<void> {
  const session = host.signedIn() ? await host.session() : null;
  if (!session) return signInLine(panel);
  panel.innerHTML = `<div class="fa-loading">${esc(t('friendAwards.mineLoading'))}</div>`;
  const rows = await session.awards.inbox();
  if (!rows) {
    panel.innerHTML = `<div class="fa-error">${esc(t('game.leaderboard.retry'))}</div>`;
    return;
  }
  if (rows.length === 0) {
    panel.innerHTML = `<div class="fa-empty">${esc(t('friendAwards.mineEmpty'))}</div>`;
    return;
  }
  const sorted = [...rows].sort((a, b) => b.createdAt - a.createdAt);
  const list = panel.ownerDocument.createElement('div');
  list.className = 'fa-mine-list';
  list.innerHTML = sorted
    .map(
      (row) =>
        `<button type="button" class="fa-mine-row fa-mine-row--clickable" data-earned-id="${row.id}">` +
        esc(
          t('friendAwards.mineRow', {
            title: row.title,
            character: row.recipientName,
            giver: row.giverName,
          }),
        ) +
        ` <span class="fa-mine-date">${esc(formatDateTime(row.createdAt))}</span>` +
        `</button>`,
    )
    .join('');
  panel.replaceChildren(list);
  const byId = new Map<number, FriendAwardHallDetail>(
    sorted.map((row) => [
      row.id,
      {
        kind: 'hall',
        id: row.id,
        title: row.title,
        description: row.description,
        recipientName: row.recipientName,
        giverName: row.giverName,
        createdAt: row.createdAt,
        ...(row.alertSoundUrl ? { alertSoundUrl: row.alertSoundUrl } : {}),
      },
    ]),
  );
  list.addEventListener('click', (ev) => {
    const target = ev.target;
    if (!(target instanceof Element)) return;
    const row = target.closest<HTMLElement>('[data-earned-id]');
    if (!row || !list.contains(row)) return;
    const detail = byId.get(Number(row.dataset.earnedId));
    if (detail) openFriendAwardDetailDialog(detail, host.soundBase);
  });
}

export async function paintGiven(panel: HTMLElement, host: FriendAwardsHubHost): Promise<void> {
  const session = host.signedIn() ? await host.session() : null;
  if (!session) return signInLine(panel);
  panel.innerHTML = `<div class="fa-loading">${esc(t('friendAwards.mineLoading'))}</div>`;
  const given = await session.awards.listGiven();
  const rows = given ? [...given].sort((a, b) => b.createdAt - a.createdAt) : [];
  if (rows.length === 0) {
    panel.innerHTML = `<div class="fa-empty">${esc(t('hudChrome.customAward.givenEmpty'))}</div>`;
    return;
  }
  panel.innerHTML =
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
