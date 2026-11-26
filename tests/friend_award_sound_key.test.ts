import { describe, expect, it } from 'vitest';
import {
  buildFriendAwardSoundStorageKey,
  friendAwardSoundApiPath,
  isFriendAwardSoundStorageKey,
  sanitizeFriendAwardSoundCatalogId,
} from '../src/sim/friend_award_sound_key';
import { friendAwardSoundPublicUrl } from '../server/custom_award_wire';

describe('friend award sound key', () => {
  it('sanitizes catalog ids', () => {
    expect(sanitizeFriendAwardSoundCatalogId('big_chungus')).toBe('big_chungus');
    expect(sanitizeFriendAwardSoundCatalogId('../evil')).toBeNull();
    expect(sanitizeFriendAwardSoundCatalogId('a b')).toBeNull();
  });

  it('builds storage keys', () => {
    expect(buildFriendAwardSoundStorageKey(12, 'woosh')).toBe('12-woosh.mp3');
    expect(buildFriendAwardSoundStorageKey(0, 'x')).toBeNull();
  });

  it('validates storage keys', () => {
    expect(isFriendAwardSoundStorageKey('9-meme_clip.mp3')).toBe(true);
    expect(isFriendAwardSoundStorageKey('evil.mp3')).toBe(false);
    expect(isFriendAwardSoundStorageKey('1-../x.mp3')).toBe(false);
  });

  it('builds api paths and wire urls', () => {
    expect(friendAwardSoundApiPath('3-airhorn.mp3')).toBe(
      '/api/friend-awards/sounds/3-airhorn.mp3',
    );
    expect(friendAwardSoundPublicUrl('3-airhorn.mp3')).toBe(
      '/api/friend-awards/sounds/3-airhorn.mp3',
    );
    expect(friendAwardSoundPublicUrl('bad')).toBeUndefined();
  });
});