import { describe, expect, it } from 'vitest';
import {
  MARSH_WIND_AMBIENCE_LOWPASS_HZ,
  marshWindAmbienceGain,
} from '../src/game/marsh_wind_ambience_core';

describe('marshWindAmbienceGain', () => {
  it('keeps Mirefen a touch quieter than the shared bed default', () => {
    expect(marshWindAmbienceGain('marsh', false)).toBe(0.1);
    expect(marshWindAmbienceGain('haunt', false)).toBe(0.14);
  });

  it('is silent in the dungeon band', () => {
    expect(marshWindAmbienceGain('marsh', true)).toBe(0);
  });

  it('pins a lowpass that removes insect hiss without going woolly', () => {
    expect(MARSH_WIND_AMBIENCE_LOWPASS_HZ).toBeGreaterThanOrEqual(2800);
    expect(MARSH_WIND_AMBIENCE_LOWPASS_HZ).toBeLessThanOrEqual(4000);
  });
});