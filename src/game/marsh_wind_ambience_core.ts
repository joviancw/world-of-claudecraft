// Global marsh-wind ambience bed (`amb_wind_marsh`): biome gain targets and the
// lowpass that keeps distant insect/frog detail from reading as a piercing hiss.

import type { BiomeId } from '../sim/types';

/** Cutoff for `amb_wind_marsh` once the bed is active (Hz). */
export const MARSH_WIND_AMBIENCE_LOWPASS_HZ = 3200;

/** Shore loop in open marsh: tame bright ripple hash without muffling dock wood. */
export const MARSH_NEAR_WATER_LOWPASS_HZ = 4600;

/** Target gain for the marsh-wind bed, or 0 when the dungeon bed owns the mix. */
export function marshWindAmbienceGain(biome: BiomeId, inDungeon: boolean): number {
  if (inDungeon) return 0;
  if (biome === 'marsh') return 0.1;
  if (biome === 'cave') return 0.13;
  if (biome === 'dusk') return 0.07;
  if (biome === 'ember') return 0.05;
  if (biome === 'amber') return 0.09;
  if (biome === 'fen') return 0.11;
  if (biome === 'night') return 0.06;
  if (biome === 'haunt') return 0.14;
  if (biome === 'jungle') return 0.1;
  if (biome === 'garden') return 0.07;
  return 0;
}