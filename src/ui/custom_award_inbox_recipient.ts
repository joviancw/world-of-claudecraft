/** True when this inbox row is for a character the signed-in account owns (an earn, not a give). */
export function customAwardInboxForOwnedCharacter(
  row: { recipientCharacterId: number },
  ownedCharacterIds: readonly number[],
): boolean {
  return ownedCharacterIds.includes(row.recipientCharacterId);
}