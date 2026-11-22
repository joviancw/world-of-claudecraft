import { describe, expect, it } from 'vitest';
import { coerceAwardCount, coerceMaxGrants } from '../src/net/custom_award_parse';

describe('coerceMaxGrants', () => {
  it('reads numeric strings from API payloads', () => {
    expect(coerceMaxGrants('8')).toBe(8);
    expect(coerceMaxGrants(0)).toBeNull();
    expect(coerceAwardCount('3')).toBe(3);
  });
});