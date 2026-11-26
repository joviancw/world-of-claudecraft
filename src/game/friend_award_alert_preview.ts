// Browse preview for friend-award alert clips (detail dialog, catalog cards).

import { resolveFriendAwardAlertSoundUrl } from '../ui/custom_award_alert_sound_url';
import { type FriendAwardAlertAudioHandle, playFriendAwardAlert } from './friend_award_alert_audio';

let activePreview: FriendAwardAlertAudioHandle | null = null;

export function previewFriendAwardAlertSound(rawUrl: string | undefined | null, base = ''): void {
  stopFriendAwardAlertPreview();
  const url = resolveFriendAwardAlertSoundUrl(rawUrl, base);
  if (!url) return;
  activePreview = playFriendAwardAlert(url);
}

export function stopFriendAwardAlertPreview(): void {
  activePreview?.stop();
  activePreview = null;
}
