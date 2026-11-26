import { describe, expect, it } from 'vitest';
import { patchPointsForAward } from '../src/sim/patch_score';

describe('patchPointsForAward', () => {
  it('awards 2 points for single-slot templates', () => {
    expect(patchPointsForAward(1)).toBe(2);
  });
  it('awards 1 point otherwise', () => {
    expect(patchPointsForAward(null)).toBe(1);
    expect(patchPointsForAward(2)).toBe(1);
    expect(patchPointsForAward(0)).toBe(1);
  });
});