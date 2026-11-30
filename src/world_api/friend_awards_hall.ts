// Public friend-awards hall (website shell + REST), grouped by account.

export interface FriendAwardsHallAward {
  id: number;
  title: string;
  description: string;
  giverName: string;
  recipientName: string;
  createdAt: number;
  alertSoundUrl?: string;
  /** Generated award art (same-origin path). */
  imageUrl?: string;
}

export interface FriendAwardsHallEntry {
  accountId: number;
  displayName: string;
  awardCount: number;
  awards: FriendAwardsHallAward[];
}