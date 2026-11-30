// Earned and Given out tabs: the account's earned awards (each opens its detail
// and plays its clip) and the awards this giver handed out.

import { esc } from '../esc';
import { friendAwardArtHtml } from '../friend_award_art';
import {
  type FriendAwardHallDetail,
  openFriendAwardDetailDialog,
} from '../friend_award_detail_dialog';
import { formatDateTime, t } from '../i18n';
import type { FriendAwardsHubHost, FriendAwardsSession } from './host';
import { keepListFresh } from './live_list';

function signInLine(panel: HTMLElement): null {
  panel.innerHTML = `<div class="fa-empty">${esc(t('friendAwards.loginToCreate'))}</div>`;
  return null;
}

function retryLine(panel: HTMLElement): void {
  panel.innerHTML = `<div class="fa-error">${esc(t('game.leaderboard.retry'))}</div>`;
}

type InboxRows = NonNullable<Awaited<ReturnType<FriendAwardsSession['awards']['inbox']>>>;
type GivenRows = NonNullable<Awaited<ReturnType<FriendAwardsSession['awards']['listGiven']>>>;

/** Paints the Earned tab, then keeps it current. The returned disposer stops the refresh. */
export async function paintEarned(
  panel: HTMLElement,
  host: FriendAwardsHubHost,
): Promise<(() => void) | null> {
  const session = host.signedIn() ? await host.session() : null;
  if (!session) return signInLine(panel);
  panel.innerHTML = `<div class="fa-loading">${esc(t('friendAwards.mineLoading'))}</div>`;
  const rows = await session.awards.inbox();
  if (rows) renderEarned(panel, host, rows);
  else retryLine(panel);
  return keepListFresh<InboxRows>({
    panel,
    read: () => session.awards.inbox(),
    render: (next) => renderEarned(panel, host, next),
    initial: rows,
  });
}

function renderEarned(panel: HTMLElement, host: FriendAwardsHubHost, rows: InboxRows): void {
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
        friendAwardArtHtml(row, 'row') +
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
        ...(row.imageUrl ? { imageUrl: row.imageUrl } : {}),
        ...(row.imagePending ? { imagePending: true } : {}),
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

/** Paints the Given out tab, then keeps it current. The returned disposer stops the refresh. */
export async function paintGiven(
  panel: HTMLElement,
  host: FriendAwardsHubHost,
): Promise<(() => void) | null> {
  const session = host.signedIn() ? await host.session() : null;
  if (!session) return signInLine(panel);
  panel.innerHTML = `<div class="fa-loading">${esc(t('friendAwards.mineLoading'))}</div>`;
  const given = await session.awards.listGiven();
  if (given) renderGiven(panel, given);
  else retryLine(panel);
  return keepListFresh<GivenRows>({
    panel,
    read: () => session.awards.listGiven(),
    render: (next) => renderGiven(panel, next),
    initial: given,
  });
}

function renderGiven(panel: HTMLElement, given: GivenRows): void {
  const rows = [...given].sort((a, b) => b.createdAt - a.createdAt);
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
          friendAwardArtHtml(row, 'row') +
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
