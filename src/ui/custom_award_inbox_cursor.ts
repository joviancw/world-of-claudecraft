// localStorage cursors for the custom-award inbox poll (shell + in-game).

export function readInboxCursor(storageKey: string): number {
  try {
    const raw = localStorage.getItem(storageKey);
    const n = raw === null ? 0 : Number(raw);
    return Number.isSafeInteger(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function writeInboxCursor(storageKey: string, awardId: number): void {
  try {
    localStorage.setItem(storageKey, String(Math.max(0, awardId)));
  } catch {
    // ignore quota errors
  }
}

export function inboxCursorKeyForUsername(username: string): string {
  return `woc_friend_award_inbox_since:${username}`;
}

export function inboxCursorKeyForCharacter(characterId: number): string {
  return `woc_friend_award_inbox_since:char:${characterId}`;
}