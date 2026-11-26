import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  previewFriendAwardAlertSound,
  stopFriendAwardAlertPreview,
} from '../src/game/friend_award_alert_preview';
import * as alertAudio from '../src/game/friend_award_alert_audio';

describe('friend_award_alert_preview', () => {
  beforeEach(() => {
    vi.spyOn(alertAudio, 'playFriendAwardAlert').mockReturnValue({ stop: vi.fn() });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('stops the prior clip when opening another preview', () => {
    const firstStop = vi.fn();
    const secondStop = vi.fn();
    vi.mocked(alertAudio.playFriendAwardAlert)
      .mockReturnValueOnce({ stop: firstStop })
      .mockReturnValueOnce({ stop: secondStop });
    previewFriendAwardAlertSound('/api/friend-awards/sounds/abc', 'http://origin');
    previewFriendAwardAlertSound('/api/friend-awards/sounds/def', 'http://origin');
    expect(firstStop).toHaveBeenCalledOnce();
    stopFriendAwardAlertPreview();
    expect(secondStop).toHaveBeenCalledOnce();
  });
});