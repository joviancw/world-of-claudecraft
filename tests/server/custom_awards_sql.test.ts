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

describe('feed page size', () => {
  it('inbox and activity SQL page by the shared size the client catch-up loop reads', async () => {
    const { CUSTOM_AWARD_FEED_PAGE_SIZE } = await import('../../src/sim/custom_award_feed_page');
    const db = await import('../../server/custom_awards_db');
    const sqls = Object.entries(db).filter(
      ([k, v]) => /INBOX_SQL|ACTIVITY_SQL/.test(k) && typeof v === 'string',
    );
    expect(sqls.length).toBeGreaterThan(0);
    for (const [, sql] of sqls) expect(sql).toContain(`LIMIT ${CUSTOM_AWARD_FEED_PAGE_SIZE}`);
  });
});
