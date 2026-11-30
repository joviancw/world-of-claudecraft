// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { buildRecipientCheckboxPicker } from '../src/ui/custom_award_form_fields';

describe('buildRecipientCheckboxPicker', () => {
  it('lists unique aliases and returns selected labels', () => {
    const doc = document;
    const picker = buildRecipientCheckboxPicker(doc, ['Amy', 'amy', 'Bob']);
    expect(picker.root.querySelectorAll('input[type=checkbox]')).toHaveLength(2);
    const boxes = [...picker.root.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
    boxes[0].checked = true;
    boxes[1].checked = true;
    expect(picker.selected()).toEqual(['Amy', 'Bob']);
    picker.reset();
    expect(picker.selected()).toEqual([]);
  });
});