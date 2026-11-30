import { parseFriendAwardImageFields } from '../ui/friend_award_image_url';
import type { CustomAwardIssueResult } from '../world_api/deeds';

export function parseCustomAwardIssueResult(body: Record<string, unknown>): CustomAwardIssueResult {
  if (body.ok === true) {
    const accountId = typeof body.recipientAccountId === 'number' ? body.recipientAccountId : 0;
    const portraitRaw = body.recipientPortraitUpdatedAt;
    const portraitUpdatedAt =
      typeof portraitRaw === 'number' && Number.isFinite(portraitRaw)
        ? Math.floor(portraitRaw)
        : null;
    const alertSoundUrl =
      typeof body.alertSoundUrl === 'string' && body.alertSoundUrl.trim() !== ''
        ? body.alertSoundUrl.trim()
        : undefined;
    const reveal =
      accountId > 0
        ? {
            recipientAccountId: accountId,
            recipientPortraitUpdatedAt: portraitUpdatedAt,
            ...(alertSoundUrl ? { alertSoundUrl } : {}),
            ...parseFriendAwardImageFields(body),
          }
        : undefined;
    return { outcome: 'ok', reveal };
  }
  const code = body.code;
  if (code === 'custom_award.not_found') return { outcome: 'not_found' };
  if (code === 'custom_award.self') return { outcome: 'self' };
  if (code === 'custom_award.duplicate') return { outcome: 'duplicate' };
  if (code === 'custom_award.daily_cap') return { outcome: 'capped' };
  if (code === 'custom_award.exhausted') return { outcome: 'exhausted' };
  if (code === 'custom_award.busy') return { outcome: 'busy' };
  return { outcome: 'failed' };
}