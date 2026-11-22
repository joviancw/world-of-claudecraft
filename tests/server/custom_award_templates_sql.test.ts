import { describe, expect, it } from 'vitest';
import {
  PATCH_CUSTOM_AWARD_TEMPLATE_SQL,
  PATCH_CUSTOM_AWARD_TEMPLATE_TEXT_SQL,
} from '../../server/custom_award_templates_db';

describe('custom award template PATCH SQL', () => {
  it('casts nullable params so Postgres can infer types on partial edits', () => {
    expect(PATCH_CUSTOM_AWARD_TEMPLATE_TEXT_SQL).toMatch(/\$3::text/);
    expect(PATCH_CUSTOM_AWARD_TEMPLATE_TEXT_SQL).toMatch(/\$4::text/);
    expect(PATCH_CUSTOM_AWARD_TEMPLATE_SQL).toMatch(/\$3::boolean/);
    expect(PATCH_CUSTOM_AWARD_TEMPLATE_SQL).toMatch(/\$4::int/);
    expect(PATCH_CUSTOM_AWARD_TEMPLATE_SQL).toMatch(/\$5::boolean/);
  });
});