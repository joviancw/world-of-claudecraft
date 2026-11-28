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

/** True once a cursor was ever stored: false on a fresh browser, where "0" is not "seen nothing". */
export function hasInboxCursor(storageKey: string): boolean {
  try {
    return localStorage.getItem(storageKey) !== null;
  } catch {
    return false;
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

/** One cursor per account (shell + every character share the inbox poll). */
export function readAccountInboxCursor(username: string, characterId?: number | null): number {
  const keys = [inboxCursorKeyForUsername(username)];
  if (characterId !== null && characterId !== undefined && characterId > 0) {
    keys.push(inboxCursorKeyForCharacter(characterId));
  }
  let since = 0;
  for (const key of keys) since = Math.max(since, readInboxCursor(key));
  return since;
}

/** False only when neither the account key nor the character key was ever stored. */
export function hasAccountInboxCursor(username: string, characterId?: number | null): boolean {
  if (hasInboxCursor(inboxCursorKeyForUsername(username))) return true;
  return (
    characterId !== null &&
    characterId !== undefined &&
    characterId > 0 &&
    hasInboxCursor(inboxCursorKeyForCharacter(characterId))
  );
}

export function writeAccountInboxCursor(
  username: string,
  awardId: number,
  characterId?: number | null,
): void {
  const id = Math.max(0, awardId);
  writeInboxCursor(inboxCursorKeyForUsername(username), id);
  if (characterId !== null && characterId !== undefined && characterId > 0) {
    writeInboxCursor(inboxCursorKeyForCharacter(characterId), id);
  }
}
