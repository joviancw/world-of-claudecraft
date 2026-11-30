import {
  projectCustomAwardPublicText,
  visibilityFromDbRow,
} from '../src/sim/custom_award_public';
import type { CustomAwardVisibility } from '../src/sim/custom_award_visibility';
import { customAwardHiddenFromVisibility } from '../src/sim/custom_award_visibility';
import {
  friendAwardSoundApiPath,
  isFriendAwardSoundStorageKey,
} from '../src/sim/friend_award_sound_key';
import type { CustomAwardInboxRow, CustomAwardRow } from './custom_awards_db';
import type { FriendAwardImageFields } from './friend_award_image_wire';

export type CustomAwardWireRow = {
  id: number;
  title: string;
  description: string;
  giverName: string;
  hidden: boolean;
  visibility: CustomAwardVisibility;
  createdAt: number;
};

export function customAwardOwnerWire(row: CustomAwardRow): CustomAwardWireRow {
  const visibility = row.visibility;
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    giverName: row.giverName,
    hidden: customAwardHiddenFromVisibility(visibility),
    visibility,
    createdAt: row.createdAt,
  };
}

export function customAwardPublicWire(row: CustomAwardRow): CustomAwardWireRow {
  const base = customAwardOwnerWire(row);
  const projected = projectCustomAwardPublicText(base);
  return { ...base, ...projected, hidden: false };
}

export type CustomAwardInboxWireRow = Omit<CustomAwardInboxRow, 'image'> &
  FriendAwardImageFields & { alertSoundUrl?: string };

export function friendAwardSoundPublicUrl(storageKey: string): string | undefined {
  if (!isFriendAwardSoundStorageKey(storageKey)) return undefined;
  return friendAwardSoundApiPath(storageKey);
}

export function friendAwardAlertSoundUrlFromStorageKey(
  storageKey: unknown,
): string | undefined {
  if (typeof storageKey !== 'string' || !storageKey.trim()) return undefined;
  return friendAwardSoundPublicUrl(storageKey.trim());
}

export function customAwardInboxWire(row: CustomAwardInboxRow): CustomAwardInboxWireRow {
  const alertSoundUrl = row.alertSoundStorageKey
    ? friendAwardSoundPublicUrl(row.alertSoundStorageKey)
    : undefined;
  const wire: CustomAwardInboxWireRow = {
    id: row.id,
    title: row.title,
    description: row.description,
    giverName: row.giverName,
    recipientName: row.recipientName,
    recipientCharacterId: row.recipientCharacterId,
    recipientAccountId: row.recipientAccountId,
    recipientPortraitUpdatedAt: row.recipientPortraitUpdatedAt,
    createdAt: row.createdAt,
  };
  if (alertSoundUrl) wire.alertSoundUrl = alertSoundUrl;
  if (row.image?.imageUrl) wire.imageUrl = row.image.imageUrl;
  else if (row.image?.imagePending) wire.imagePending = true;
  return wire;
}

export function customAwardRowFromDb(r: {
  id: unknown;
  title: unknown;
  description: unknown;
  giver_name: unknown;
  hidden: unknown;
  visibility?: unknown;
  created_at: unknown;
}): CustomAwardRow {
  const hidden = r.hidden === true;
  const visibility = visibilityFromDbRow(hidden, r.visibility);
  return {
    id: Number(r.id),
    title: typeof r.title === 'string' ? r.title : '',
    description: typeof r.description === 'string' ? r.description : '',
    giverName: typeof r.giver_name === 'string' ? r.giver_name : '',
    hidden: customAwardHiddenFromVisibility(visibility),
    visibility,
    createdAt: new Date(r.created_at as string | Date).getTime(),
  };
}