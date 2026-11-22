import { describe, expect, it } from 'vitest';
import { privateRealmEligibleParticipantCount, weekendScaleForMemberCount } from '../src/sim/private_realm_weekend_scale';
import { resolvePrivateRealmRules } from '../src/sim/private_realm';
import type { InstanceSlot } from '../src/sim/sim';

const rules = resolvePrivateRealmRules({
  dungeons: { dynamicScaleByPlayerCount: true },
});

describe('weekendScaleForMemberCount', () => {
  it.each([
    [8, 1.5, 1.15],
    [9, 1.7, 1.2],
  ] as const)('maps %i players to hp %s dmg %s', (n, hp, dmg) => {
    expect(weekendScaleForMemberCount(rules, n)).toEqual({ hp, dmg });
  });

  it('uses flat dungeon multipliers when dynamic scaling is off', () => {
    const flat = resolvePrivateRealmRules();
    expect(weekendScaleForMemberCount(flat, 9)).toEqual({
      hp: flat.dungeons.healthMultiplier,
      dmg: flat.dungeons.damageMultiplier,
    });
  });
});

describe('privateRealmEligibleParticipantCount', () => {
  it('counts only raid members who entered the claim', () => {
    const inst = {
      partyKey: 'party:1',
      enteredBy: new Set([1, 2, 3]),
    } as unknown as InstanceSlot;
    const ctx = {
      partyOf: (pid: number) =>
        pid === 1
          ? { id: 1, raid: true, members: [1, 2, 3, 4, 5, 6, 7, 8] }
          : null,
      entities: new Map([
        [1, { kind: 'player' }],
        [2, { kind: 'player' }],
        [3, { kind: 'player' }],
      ]),
    };
    expect(privateRealmEligibleParticipantCount(ctx as never, inst)).toBe(3);
  });
});