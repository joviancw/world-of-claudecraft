import { describe, expect, it } from 'vitest';
import {
  LIST_USED_ALERT_SOUND_IDS_SQL,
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

describe('used alert sound ids SQL', () => {
  it('only counts finished clips of OTHER templates in this realm', () => {
    expect(LIST_USED_ALERT_SOUND_IDS_SQL).toMatch(/realm = \$1/);
    expect(LIST_USED_ALERT_SOUND_IDS_SQL).toMatch(/id <> \$2/);
    expect(LIST_USED_ALERT_SOUND_IDS_SQL).toMatch(/alert_sound_status = 'ready'/);
    expect(LIST_USED_ALERT_SOUND_IDS_SQL).toMatch(/alert_sound_catalog_id IS NOT NULL/);
  });
});
