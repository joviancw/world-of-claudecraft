import type { CustomAwardInboxRow } from '../world_api/deeds';
import type { CustomAwardRevealPayload } from './hud/custom_awards/custom_award_reveal_view';

export function customAwardRevealPortraitFields(
  row: Partial<Pick<CustomAwardInboxRow, 'recipientAccountId' | 'recipientPortraitUpdatedAt'>>,
): Pick<CustomAwardRevealPayload, 'recipientAccountId' | 'recipientPortraitUpdatedAt'> {
  const recipientAccountId = row.recipientAccountId;
  if (typeof recipientAccountId !== 'number' || !Number.isInteger(recipientAccountId)) return {};
  if (recipientAccountId <= 0) return {};
  const updated = row.recipientPortraitUpdatedAt;
  const recipientPortraitUpdatedAt =
    typeof updated === 'number' && Number.isFinite(updated) ? Math.floor(updated) : null;
  return { recipientAccountId, recipientPortraitUpdatedAt };
}
