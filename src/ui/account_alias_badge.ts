import { esc } from './esc';

/** Top leaderboard rows show the account alias beside the character name. */
export function accountAliasBesideNameHtml(
  characterName: string,
  accountAlias: string | undefined,
  rank: number,
  topRanks = 3,
): string {
  const alias = accountAlias?.trim() ?? '';
  if (!alias || rank > topRanks) {
    return esc(characterName);
  }
  return `${esc(characterName)} <span class="lb-account-alias hs-account-alias">${esc(alias)}</span>`;
}