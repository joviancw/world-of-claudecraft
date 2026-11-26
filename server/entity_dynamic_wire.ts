// Dynamic projection of an entity for snapshot records: position, vitals, cast,
// movement bits, ownership, loot and auras. Sibling of entity_identity_wire.ts.
// Dynamic fields are re-sent whole in every full or lite record, so the
// conditional ones keep their absent-means-unset semantics.

import { lootHasGoneFfa } from '../src/sim/loot/loot_ffa';
import { corpseHasDecayed } from '../src/sim/respawn_policy';
import { threatEntries } from '../src/sim/threat';
import type { Entity } from '../src/sim/types';
import { writeEntityStatusWire } from './entity_status_wire';
import { wireAura } from './snapshot_timer_wire';
import { round2 } from './tick_perf_log';
import { ferryDeckWire } from './transport_head';
import { writeWorldBossWireFields } from './world_boss_wire';

export function dynamicFields(e: Entity, includeAuras = true): Record<string, unknown> {
  const out: Record<string, unknown> = {
    x: round2(e.pos.x),
    y: round2(e.pos.y),
    z: round2(e.pos.z),
    f: round2(e.facing),
    hp: e.hp,
    mhp: e.maxHp,
  };
  if (e.dead) out.dead = 1;
  if (e.ghost) out.gh = 1; // released spirit (ghost form); renders translucent
  if (e.lootable) out.loot = 1;
  if (e.hostile) out.h = 1;
  writeEntityStatusWire(e, out); // the /afk, /pvp and bounty display bits
  writeWorldBossWireFields(e, out);
  // The target frame's resource bar: type + current/max, sent only for entities
  // that HAVE a resource (players and caster mobs; a resource-less wolf omits all
  // three and the frame hides its bar). The rounded res keeps an idle entity's
  // serialized record byte-stable so the per-entity dyn cache keeps eliding; the
  // SELF record still overrides with its own precise res/mres/rtype fields.
  if (e.resourceType) {
    out.rtype = e.resourceType;
    out.res = Math.round(e.resource);
    out.mres = e.maxResource;
  }
  if (e.castingAbility) {
    out.cast = e.castingAbility;
    out.castRem = round2(e.castRemaining);
    out.castTot = round2(e.castTotal);
    if (e.castTargetId !== null) out.castTgt = e.castTargetId;
    if (e.channeling) out.chan = 1;
  }
  // Target/target-of-target swing-timer bar: the general (non-self) mirror of the self-only
  // `swing` field above selfWireJson, gated on autoAttack so an idle entity costs nothing
  // extra on the broadcast (same style as the castingAbility gate above it). No weapon-speed
  // field rides with it: the client's targetSwingTimerState degrades gracefully to the raw
  // swingTimer as its first-frame period guess, self-correcting at the next swing-reset
  // edge, trading one swing's worth of first-frame fill accuracy for not adding a second
  // field to every broadcast tick for every auto-attacking entity in interest range.
  if (e.autoAttack) out.swing = round2(e.swingTimer);
  // Mount summon/dismount transition, so every client can time the summon FX / call
  // pose and the self-extrapolator can root the local player in lockstep. Volatile
  // (rides the per-tick dynamic fields, not identity): mcr omitted when idle (0), mck
  // omitted while dismounting or idle (''). The sim reads mountCastRemaining (movement
  // root), so it is actionable and always rides when non-zero.
  if (e.mountCastRemaining) out.mcr = round2(e.mountCastRemaining);
  if (e.mountCastKey) out.mck = e.mountCastKey;
  if (e.sitting || e.eating || e.drinking) out.sit = 1;
  if (e.riftSliding) out.sld = 1; // ice-slide: render a frozen gliding pose
  // Ledge climb: quantized progress (1..99), not the arc. The client never
  // re-simulates the pull (the server owns it and streams the resulting
  // positions); it needs the movement bit to stop predicting a fall, plus
  // progress so the pull-up pose tracks the motion.
  if (e.climb) {
    const t = e.climb.elapsed / e.climb.duration;
    out.cl = Math.max(1, Math.min(99, Math.round(t * 100)));
  }
  if (e.leap) out.lp = 1; // Vaulting Charge: server-owned movement arc
  if (e.ferryRide) out.fry = ferryDeckWire(e); // a passenger's deck spot (transport_head.ts)
  if (e.weaponStowed) out.ws = 1; // Z-key sheathe: weapons render on the back
  if (e.helmHidden) out.hh = 1; // paperdoll eye toggle: kit helm left off the composed body
  if (e.aggroTargetId !== null) out.aggro = e.aggroTargetId;
  if (e.forcedTargetId !== null) out.ft = e.forcedTargetId;
  if (e.forcedTargetTimer > 0) out.ftm = round2(e.forcedTargetTimer);
  // A player's/bot's SELECTED target (mobs use aggroTargetId above): rides so the
  // client can render the target-of-target frame for a PLAYER target, exactly as
  // `aggro` already enables it for a mob/pet target. Emitted only for an entity that
  // HAS a target (players/bots in combat), so idle mobs (targetId stays null) add
  // nothing. The SELF record still carries its own precise `target` field.
  if (e.targetId !== null) out.tgt = e.targetId;
  if (e.tappedById !== null) out.tap = e.tappedById;
  // corpse harvest claim (single-use, first-come): the online corpse picker
  // must stop offering a corpse another player already harvested
  if (e.harvestClaimedBy !== null) out.hcb = e.harvestClaimedBy;
  // loot owner-lock lapse (FFA): the online corpse picker must offer a
  // stranger's aged-out corpse again for a deliberate manual loot, the same
  // reliability contract hcb gives harvest claims. Flips once per corpse, so
  // the per-entity dyn cache re-serializes exactly one changed record.
  if (e.kind === 'mob' && e.lootable && lootHasGoneFfa(e.lootFfaTimer)) out.ffa = 1;
  if (e.kind === 'mob' && corpseHasDecayed(e.dead, e.corpseTimer)) out.cd = 1; // corpse decayed
  if (e.ownerId !== null) out.own = e.ownerId;
  if (e.overheadEmoteId) {
    out.emo = e.overheadEmoteId;
    out.emoSeq = e.overheadEmoteSeq;
  }
  if (e.ownerId !== null) {
    out.pm = e.petMode;
    out.pt = round2(e.petTauntTimer);
    if (e.petAutoTaunt) out.pa = 1;
    if (e.petAutoWaterJet) out.pw = 1;
    if ((e.petSkillTimer ?? 0) > 0) out.ps = round2(e.petSkillTimer ?? 0);
    if (e.petAutoSkill) out.px = 1;
  }
  if (e.rangedPower) out.rp = e.rangedPower;
  // Remote Paladins need the compact active-charge count so every client can
  // render Ascension's orbiting seals. Self snapshots additionally carry pdev
  // with the exact Devotion value and remaining duration for the local HUD.
  if (e.kind === 'player' && e.templateId === 'paladin') {
    // Omit-when-default like the fields above (review 3050): the idle 0 was
    // serialized into every snapshot for every remote paladin.
    const ascensionCharges = e.paladinDevotion?.ascensionCharges ?? 0;
    if (ascensionCharges > 0) out.pasc = ascensionCharges;
  }
  // top hate-table entries so the party threat meter shows real numbers
  if (e.kind === 'mob' && !e.dead && e.threat.size > 0) out.thr = threatEntries(e, 8);
  if (includeAuras && e.auras.length > 0) {
    out.auras = e.auras.map(wireAura);
  }
  if ((e.kind === 'mob' || e.kind === 'player') && e.lootable && e.loot) {
    out.lootList = { copper: e.loot.copper, items: e.loot.items };
  }
  return out;
}
