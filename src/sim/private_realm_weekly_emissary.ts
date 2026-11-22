// Private-realm weekly emissary: swap an active charge without waiting for week roll.

import type { PrivateRealmRules } from './private_realm';
import type { PlayerMeta } from './sim';
import type { WeeklyQuestProgress } from './types';

export function privateRealmMaySwapWeeklyQuest(
  rules: PrivateRealmRules | null | undefined,
  progress: WeeklyQuestProgress | null | undefined,
): boolean {
  return !!rules && progress?.state === 'active';
}

export function applyWeeklyQuestSwap(
  meta: PlayerMeta,
  questId: string,
  week: string,
): WeeklyQuestProgress {
  const next: WeeklyQuestProgress = {
    questId,
    week,
    count: 0,
    state: 'active',
  };
  meta.weeklyQuest = next;
  meta.wireRev++;
  return next;
}