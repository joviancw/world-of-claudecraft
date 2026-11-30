// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { authoredCardDetailBlockedTarget } from '../src/ui/friend_awards/authored_card_interaction';

describe('authored card detail vs edit interaction', () => {
  it('blocks the detail sheet while the player uses the inline edit form', () => {
    const root = document.createElement('article');
    root.setAttribute('data-template-id', '1');
    root.innerHTML =
      '<h3 class="fa-catalog-title">Title</h3>' +
      '<div class="fa-authored-actions">' +
      '<button type="button" data-fa-action="edit">Edit</button></div>' +
      '<div class="fa-authored-edit"><textarea class="fa-create-input"></textarea></div>';
    document.body.append(root);
    const textarea = root.querySelector('textarea');
    expect(textarea).not.toBeNull();
    expect(authoredCardDetailBlockedTarget(textarea)).toBe(true);
    expect(authoredCardDetailBlockedTarget(root.querySelector('[data-fa-action="edit"]'))).toBe(
      true,
    );
    expect(authoredCardDetailBlockedTarget(root.querySelector('h3'))).toBe(false);
    root.remove();
  });
});
