// Load the full inbox row (custom image + alert clip) for a realm chat announcement so
// the reveal overlay matches Book of Deeds, without waiting on the slow inbox poll.

import { fetchCustomAwardActivity } from '../net/custom_award_activity_client';
import { fetchCustomAwardInbox } from '../net/custom_award_inbox_client';
import type { IWorld } from '../world_api';
import type { CustomAwardInboxRow } from '../world_api/deeds';
import { readAccountInboxCursor, readInboxCursor } from './custom_award_inbox_cursor';
import {
  type CustomAwardAnnouncementParts,
  parseCustomAwardAnnouncement,
  parseCustomAwardSent,
} from './custom_award_log_feedback';
import { pokeCustomAwardGameInbox, pokeCustomAwardRealmActivity } from './custom_award_notify_poke';
import { realmActivityCursorKey } from './custom_award_realm_activity';

/** Thin sink so this module does not import the HUD celebrations coordinator. */
export interface CustomAwardCelebrationSink {
  row(row: CustomAwardInboxRow): boolean;
  unlocked(parts: CustomAwardAnnouncementParts): void;
  issuedLine(detailLine: string): void;
  refreshDeeds(): void;
  readonly suppressingSentLine: boolean;
}

export function matchCustomAwardAnnouncement(
  row: CustomAwardInboxRow,
  parts: CustomAwardAnnouncementParts,
): boolean {
  return (
    row.recipientName === parts.recipient &&
    row.title === parts.title &&
    row.giverName === parts.giver
  );
}

export interface CustomAwardCelebrateFetchAuth {
  token: string;
  base: string;
  username: string;
  characterId?: number | null;
}

type OnlineCelebrateWorld = IWorld & {
  token?: string;
  base?: string;
  username?: string | null;
  characterId?: number;
};

/** Session fields on the online ClientWorld; null offline or before auth. */
export function customAwardCelebrateAuthFromWorld(
  world: IWorld,
): CustomAwardCelebrateFetchAuth | null {
  const w = world as OnlineCelebrateWorld;
  if (world.customAwards === null || typeof w.token !== 'string' || !w.token) return null;
  const username = typeof w.username === 'string' ? w.username.trim() : '';
  if (!username) return null;
  return {
    token: w.token,
    base: typeof w.base === 'string' ? w.base : '',
    username,
    characterId: typeof w.characterId === 'number' ? w.characterId : null,
  };
}

/** A few ids of slack so a cursor that moved during the chat line still includes the grant. */
const CURSOR_SLACK = 8;

export async function findCustomAwardCelebrationRow(
  parts: CustomAwardAnnouncementParts,
  auth: CustomAwardCelebrateFetchAuth,
): Promise<CustomAwardInboxRow | null> {
  const sinceInbox = Math.max(
    0,
    readAccountInboxCursor(auth.username, auth.characterId) - CURSOR_SLACK,
  );
  const inbox = await fetchCustomAwardInbox(auth.token, auth.base, sinceInbox);
  if (inbox) {
    const hit = inbox.find((r) => matchCustomAwardAnnouncement(r, parts));
    if (hit) return hit;
  }
  const sinceAct = Math.max(
    0,
    readInboxCursor(realmActivityCursorKey(auth.username)) - CURSOR_SLACK,
  );
  const activity = await fetchCustomAwardActivity(auth.token, auth.base, sinceAct);
  if (!activity) return null;
  return activity.find((r) => matchCustomAwardAnnouncement(r, parts)) ?? null;
}

/** Chat lines name the award only; pull the inbox row so the reveal gets image and sound URLs. */
export async function celebrateCustomAwardFromChat(
  world: IWorld,
  celebrations: CustomAwardCelebrationSink,
  parts: CustomAwardAnnouncementParts,
): Promise<void> {
  const auth = customAwardCelebrateAuthFromWorld(world);
  if (!auth) return;
  const row = await findCustomAwardCelebrationRow(parts, auth);
  if (row) celebrations.row(row);
}

/** True when the line was a friend-award announcement (the default achievement cue must stay off). */
export function handleFriendAwardChatLog(
  text: string,
  world: IWorld,
  celebrations: CustomAwardCelebrationSink,
  selfPlayerName: string | undefined,
  logSentNotice: (line: string) => void,
  localizeSent: (line: string) => string | null,
): boolean {
  const announced = parseCustomAwardAnnouncement(text);
  const friendAwardsLive = world.customAwards !== null;
  if (announced) {
    if (friendAwardsLive) {
      pokeCustomAwardRealmActivity();
      pokeCustomAwardGameInbox();
      void celebrateCustomAwardFromChat(world, celebrations, announced);
    } else {
      celebrations.unlocked(announced);
    }
    if (announced.recipient === selfPlayerName) celebrations.refreshDeeds();
    return true;
  }
  const sent = parseCustomAwardSent(text);
  if (!sent) return false;
  const sentLine = localizeSent(text) ?? text;
  if (!celebrations.suppressingSentLine && !friendAwardsLive) {
    celebrations.issuedLine(text);
  } else {
    logSentNotice(sentLine);
  }
  return false;
}
