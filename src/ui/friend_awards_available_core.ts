import { friendAwardTitleKey } from '../sim/friend_award_title_key';
import type { CustomAwardCatalogEntry } from '../world_api/deeds';

export function earnedFriendAwardTitleKeys(awards: readonly { title: string }[]): Set<string> {
  const out = new Set<string>();
  for (const a of awards) {
    const key = friendAwardTitleKey(a.title);
    if (key) out.add(key);
  }
  return out;
}

/** Public catalog rows the account has not earned yet and that still have grant slots. */
export function filterAvailableFriendAwardCatalog(
  catalog: readonly CustomAwardCatalogEntry[],
  earnedTitleKeys: ReadonlySet<string>,
): CustomAwardCatalogEntry[] {
  return catalog.filter((e) => {
    if (e.exhausted) return false;
    const key = friendAwardTitleKey(e.title);
    return Boolean(key) && !earnedTitleKeys.has(key);
  });
}