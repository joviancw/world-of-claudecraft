import { describe, expect, it } from 'vitest';
import { customAwardInboxForOwnedCharacter } from '../src/ui/custom_award_inbox_recipient';

describe('customAwardInboxForOwnedCharacter', () => {
  it('is true only when the row targets an owned character', () => {
    expect(customAwardInboxForOwnedCharacter({ recipientCharacterId: 2 }, [1, 2])).toBe(true);
    expect(customAwardInboxForOwnedCharacter({ recipientCharacterId: 9 }, [1, 2])).toBe(false);
  });
});