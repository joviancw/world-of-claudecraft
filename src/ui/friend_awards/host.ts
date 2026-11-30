// The seam between the Friend Awards hub (browse, my creations, earned, given,
// available) and where it is mounted. The website shell builds a host from the
// REST api; the in-game Book of Deeds builds one from IWorld. The hub itself
// never learns which.

import type {
  CustomAwardCatalogEntry,
  CustomAwardIssueReveal,
  CustomAwardsSource,
  CustomAwardTemplatesSource,
  UserSoundsSource,
} from '../../world_api/deeds';

export type FriendAwardsTab = 'browse' | 'authored' | 'earned' | 'given' | 'available' | 'sounds';

export const FRIEND_AWARDS_TABS: readonly FriendAwardsTab[] = [
  'browse',
  'authored',
  'earned',
  'given',
  'available',
  'sounds',
];

/** The signed-in giver: the sources every personal tab reads and writes through. */
export interface FriendAwardsSession {
  templates: CustomAwardTemplatesSource;
  awards: CustomAwardsSource;
  /** The character that issues awards (the reveal names it as the giver). */
  giverName: string;
}

export interface FriendAwardIssuedInfo {
  /** Locale-formatted label for UI (one name or a conjunction list). */
  recipientName: string;
  /** Raw recipient labels when more than one player earned the award at once. */
  recipientNames?: readonly string[];
  title: string;
  description: string;
  giverName: string;
  reveal?: CustomAwardIssueReveal;
}

export interface FriendAwardsHubHost {
  /** API origin for resolving alert clip urls ('' = same origin). */
  readonly soundBase: string;
  /** False for a guest: the personal tabs show the sign-in line. */
  signedIn(): boolean;
  /** The personal sources, or null when signed out or no character exists. */
  session(): Promise<FriendAwardsSession | null>;
  /** The public catalog (works for guests); null on failure. */
  catalog(): Promise<readonly CustomAwardCatalogEntry[] | null>;
  /** An award was issued: the host owns the celebration and refresh pokes. */
  onIssued(info: FriendAwardIssuedInfo): void;
  /** The player's own award clips (the My sounds tab is hidden without it); online hosts only. */
  readonly userSounds?: UserSoundsSource;
  /** Website only: mounts the account portrait uploader above the create form. */
  mountPortrait?(el: HTMLElement): void;
}
