// Weekend-mode enemy tuning for raid groups in five-player dungeons: HP and
// damage multipliers by live participant count (8 vs 9), with optional env
// fallbacks from PrivateRealmDungeonRules.

import type { PrivateRealmGroupScale, PrivateRealmRules } from './private_realm';
import { PARTY_MAX } from './social/party';
import type { SimContext } from './sim_context';

/** Starting tuning for a raid-sized group (not verified balance values). */
export const WEEKEND_SCALE_BY_PLAYERS: Readonly<Record<number, PrivateRealmGroupScale>> =
  Object.freeze({
    8: Object.freeze({ hp: 1.5, dmg: 1.15 }),
    9: Object.freeze({ hp: 1.7, dmg: 1.2 }),
  });

export const WEEKEND_RAID_MIN_PLAYERS = 8;
export const WEEKEND_RAID_MAX_PLAYERS = 9;

export function weekendDynamicScalingEnabled(rules: PrivateRealmRules | null): boolean {
  return rules?.dungeons.dynamicScaleByPlayerCount === true;
}

/** Multipliers for a raid larger than a party; null keeps stock dungeon tuning. */
export function weekendScaleForMemberCount(
  rules: PrivateRealmRules,
  memberCount: number,
): PrivateRealmGroupScale | null {
  if (memberCount <= PARTY_MAX) return null;
  if (rules.dungeons.dynamicScaleByPlayerCount) {
    const exact = WEEKEND_SCALE_BY_PLAYERS[memberCount];
    if (exact) return exact;
    if (memberCount >= WEEKEND_RAID_MAX_PLAYERS) {
      return WEEKEND_SCALE_BY_PLAYERS[WEEKEND_RAID_MAX_PLAYERS]!;
    }
    if (memberCount >= WEEKEND_RAID_MIN_PLAYERS) {
      return WEEKEND_SCALE_BY_PLAYERS[WEEKEND_RAID_MIN_PLAYERS]!;
    }
  }
  return {
    hp: rules.dungeons.healthMultiplier,
    dmg: rules.dungeons.damageMultiplier,
  };
}

/** Players who entered this claim and are still on the owning raid roster. */
export function privateRealmEligibleParticipantCount(
  ctx: SimContext,
  inst: { partyKey: string | null; enteredBy: ReadonlySet<number> },
): number {
  if (!inst.partyKey?.startsWith('party:')) return 0;
  for (const pid of inst.enteredBy) {
    const party = ctx.partyOf(pid);
    if (!party || `party:${party.id}` !== inst.partyKey || !party.raid) continue;
    let count = 0;
    for (const memberId of party.members) {
      if (!inst.enteredBy.has(memberId)) continue;
      const e = ctx.entities.get(memberId);
      if (!e || e.kind !== 'player') continue;
      count++;
    }
    return count;
  }
  return 0;
}