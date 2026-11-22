import { describe, expect, it } from 'vitest';
import { normalizeTemplateMaxGrants } from '../server/custom_award_grant';

describe('normalizeTemplateMaxGrants', () => {
  it('maps empty to unlimited and clamps to ceiling', () => {
    expect(normalizeTemplateMaxGrants(null, 8)).toBeNull();
    expect(normalizeTemplateMaxGrants(0, 8)).toBeNull();
    expect(normalizeTemplateMaxGrants(99, 8)).toBe(8);
    expect(normalizeTemplateMaxGrants(3, 8)).toBe(3);
  });
});