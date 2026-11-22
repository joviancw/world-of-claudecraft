import { describe, expect, it } from 'vitest';
import { INSERT_CUSTOM_AWARD_FROM_TEMPLATE_SQL } from '../../server/custom_awards_db';

describe('INSERT_CUSTOM_AWARD_FROM_TEMPLATE_SQL', () => {
  it('uses contiguous $1..$6 placeholders matching the six bound params', () => {
    expect(INSERT_CUSTOM_AWARD_FROM_TEMPLATE_SQL).toMatch(/\$5::int/);
    expect(INSERT_CUSTOM_AWARD_FROM_TEMPLATE_SQL).toMatch(/\$6::bigint/);
    expect(INSERT_CUSTOM_AWARD_FROM_TEMPLATE_SQL).not.toMatch(/\$[789]\b/);
    expect(INSERT_CUSTOM_AWARD_FROM_TEMPLATE_SQL).not.toMatch(/\$[5-6]\b(?!\s*::)/);
  });
});