import { describe, expect, it } from 'vitest';
import {
  DELETE_UNUSED_CUSTOM_AWARD_TEMPLATE_SQL,
  FAIL_TEMPLATE_IMAGE_JOBS_SQL,
  TEMPLATE_DELETE_LOCKED_SQL,
} from '../../server/custom_award_template_delete';

describe('custom award template delete SQL', () => {
  it('fails in-flight image jobs when a template is removed', () => {
    expect(FAIL_TEMPLATE_IMAGE_JOBS_SQL).toMatch(/template_deleted/);
    expect(FAIL_TEMPLATE_IMAGE_JOBS_SQL).toMatch(/template_id = \$1/);
  });

  it('deletes only when no active grant references the template', () => {
    expect(DELETE_UNUSED_CUSTOM_AWARD_TEMPLATE_SQL).toMatch(/NOT a\.rejected/);
    expect(DELETE_UNUSED_CUSTOM_AWARD_TEMPLATE_SQL).toMatch(/owner_account_id = \$2/);
  });

  it('distinguishes locked templates from missing ones', () => {
    expect(TEMPLATE_DELETE_LOCKED_SQL).toMatch(/NOT a\.rejected/);
    expect(TEMPLATE_DELETE_LOCKED_SQL).toMatch(/> 0/);
  });
});