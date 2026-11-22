import { describe, expect, it } from 'vitest';
import { enterDungeon } from '../src/sim/instances/dungeons';
import { resolvePrivateRealmRules } from '../src/sim/private_realm';
import { RAID_ATTUNEMENT_QUEST } from './helpers/instanced_contexts';
import { Sim } from '../src/sim/sim';

const LOCKED_UNTIL = 9_999_999_999;

function raidReady(sim: Sim, leader: number, attuned: boolean): void {
  const meta = sim.players.get(leader)!;
  if (attuned) meta.questsDone.add(RAID_ATTUNEMENT_QUEST);
  while ((sim.partyOf(leader)?.members.length ?? 1) < 5) {
    const filler = sim.addPlayer('priest', `Fill${sim.players.size}`);
    sim.partyInvite(filler, leader);
    sim.partyAccept(filler);
    if (attuned) sim.players.get(filler)!.questsDone.add(RAID_ATTUNEMENT_QUEST);
  }
  sim.convertPartyToRaid(leader);
}

describe('private realm raid lockouts', () => {
  it('ignores an active nythraxis lock when entering', () => {
    const sim = new Sim({
      seed: 3,
      playerClass: 'warrior',
      noPlayer: true,
      privateRealm: resolvePrivateRealmRules(),
    });
    const leader = sim.addPlayer('warrior', 'Lead');
    raidReady(sim, leader, true);
    sim.players.get(leader)!.raidLockouts.set('nythraxis_boss_arena', LOCKED_UNTIL);
    expect(enterDungeon(sim.ctx, 'nythraxis_boss_arena', leader)).toBe(true);
  });

  it('stock realms still respect an active nythraxis lock', () => {
    const sim = new Sim({ seed: 3, playerClass: 'warrior', noPlayer: true });
    const leader = sim.addPlayer('warrior', 'Lead');
    raidReady(sim, leader, true);
    sim.players.get(leader)!.raidLockouts.set('nythraxis_boss_arena', LOCKED_UNTIL);
    expect(enterDungeon(sim.ctx, 'nythraxis_boss_arena', leader)).toBe(false);
  });

  it('opens nythraxis without attunement on a private realm', () => {
    const sim = new Sim({
      seed: 4,
      playerClass: 'warrior',
      noPlayer: true,
      privateRealm: resolvePrivateRealmRules(),
    });
    const leader = sim.addPlayer('warrior', 'Lead');
    raidReady(sim, leader, false);
    expect(sim.players.get(leader)!.questsDone.has(RAID_ATTUNEMENT_QUEST)).toBe(false);
    expect(enterDungeon(sim.ctx, 'nythraxis_boss_arena', leader)).toBe(true);
  });

  it('stock realms still require nythraxis attunement', () => {
    const sim = new Sim({ seed: 4, playerClass: 'warrior', noPlayer: true });
    const leader = sim.addPlayer('warrior', 'Lead');
    raidReady(sim, leader, false);
    expect(enterDungeon(sim.ctx, 'nythraxis_boss_arena', leader)).toBe(false);
  });
});