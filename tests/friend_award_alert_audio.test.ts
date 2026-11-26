import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FRIEND_AWARD_ALERT_MAX_MS,
  playFriendAwardAlert,
} from '../src/game/friend_award_alert_audio';

describe('playFriendAwardAlert', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('stops playback after the hard cap', () => {
    const pause = vi.fn();
    const play = vi.fn().mockResolvedValue(undefined);
    class FakeAudio {
      preload = '';
      currentTime = 0;
      src = 'http://test/sound.mp3';
      pause = pause;
      play = play;
      addEventListener = vi.fn();
    }
    vi.stubGlobal('Audio', FakeAudio);
    const handle = playFriendAwardAlert('http://test/sound.mp3');
    vi.advanceTimersByTime(FRIEND_AWARD_ALERT_MAX_MS);
    handle.stop();
    expect(pause).toHaveBeenCalled();
  });

  it('returns a no-op handle for empty urls', () => {
    const handle = playFriendAwardAlert('');
    expect(() => handle.stop()).not.toThrow();
  });
});