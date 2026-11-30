// In-game host: the hub's sources come from IWorld (the online ClientWorld wraps
// the same REST clients the website uses, including the My sounds clips; the offline Sim
// has none, so the tab is simply not offered there).

import type { IWorld } from '../../world_api';
import type { CustomAwardIssueReveal } from '../../world_api/deeds';
import type { FriendAwardsHubHost, FriendAwardsSession } from './host';

/** True when this world can run the Friend Awards hub (online, signed in). */
export function gameHasFriendAwards(world: IWorld): boolean {
  return world.customAwardTemplates != null && world.customAwards != null;
}

export interface GameFriendAwardsHostDeps {
  world(): IWorld;
  /** The Hud celebration + refresh for an issued award. */
  onIssued(
    title: string,
    recipient: string,
    reveal?: CustomAwardIssueReveal,
    multiRecipient?: boolean,
  ): void;
}

export function gameFriendAwardsHost(deps: GameFriendAwardsHostDeps): FriendAwardsHubHost {
  const session = (): FriendAwardsSession | null => {
    const world = deps.world();
    const templates = world.customAwardTemplates;
    const awards = world.customAwards;
    if (!templates || !awards) return null;
    return { templates, awards, giverName: world.player?.name ?? '' };
  };
  return {
    // Same-origin clip urls, exactly as the in-game reveal resolves them.
    soundBase: '',
    signedIn: () => session() !== null,
    session: async () => session(),
    catalog: async () => (await deps.world().customAwardTemplates?.catalog()) ?? null,
    onIssued: (info) =>
      deps.onIssued(
        info.title,
        info.recipientName,
        info.reveal,
        (info.recipientNames?.length ?? 0) > 1,
      ),
    // The same My sounds source the website uses (online only), read at paint time.
    get userSounds() {
      return deps.world().userSounds ?? undefined;
    },
  };
}
