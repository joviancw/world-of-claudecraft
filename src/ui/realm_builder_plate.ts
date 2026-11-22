// Gold-plaque text for the Eastbrook monument: recipient name and, on friend
// awards, the award title beneath it.

import { isFriendAwardHonour } from '../sim/content/realm_builder_friend_award_spotlight';
import type { RealmBuilderHonour } from '../sim/content/realm_builders';
import { displayRealmBuilderName } from './realm_builder_name';

export interface RealmBuilderPlateLines {
  name: string;
  awardTitle?: string;
}

export function realmBuilderPlateLines(honour: RealmBuilderHonour): RealmBuilderPlateLines {
  const name = displayRealmBuilderName(honour);
  if (isFriendAwardHonour(honour)) {
    return { name, awardTitle: honour.awardTitle!.trim() };
  }
  return { name };
}