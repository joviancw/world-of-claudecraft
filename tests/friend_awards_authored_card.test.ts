import { describe, expect, it } from 'vitest';
import { templateAuthoredListCardHtml } from '../src/ui/friend_awards/catalog_cards';
import type { CustomAwardTemplateView } from '../src/world_api/deeds';

const row = {
  id: 3,
  title: 'Brave',
  description: 'Nice',
  isPublic: false,
  defaultVisibility: 'secret',
  maxGrants: null,
  grantsUsed: 0,
  exhausted: false,
  createdAt: 1,
} as CustomAwardTemplateView;

describe('templateAuthoredListCardHtml', () => {
  it('includes Issue, Delete, and Edit buttons in the card markup', () => {
    const html = templateAuthoredListCardHtml(row);
    expect(html).toContain('data-fa-action="issue"');
    expect(html).toContain('data-fa-action="delete"');
    expect(html).toContain('data-fa-action="edit"');
    expect(html).toContain('data-fa-template-delete="1"');
  });

  it('disables delete when the template already has earners', () => {
    const html = templateAuthoredListCardHtml({ ...row, grantsUsed: 2 });
    expect(html).toMatch(/data-fa-action="delete"[^>]*disabled/);
  });

  it('shows the sound-picker spinner while the alert clip is still pending', () => {
    const html = templateAuthoredListCardHtml({ ...row, alertSoundStatus: 'pending' });
    expect(html).toContain('woc-spinner');
    expect(html).toContain('data-fa-sound="pending"');
    expect(templateAuthoredListCardHtml({ ...row, alertSoundStatus: 'ready' })).not.toContain(
      'woc-spinner',
    );
  });

  it('keeps Issue disabled until the alert clip is ready', () => {
    expect(templateAuthoredListCardHtml({ ...row, alertSoundStatus: 'pending' })).toMatch(
      /data-fa-action="issue"[^>]*disabled/,
    );
    expect(templateAuthoredListCardHtml({ ...row, alertSoundStatus: 'ready' })).not.toMatch(
      /data-fa-action="issue"[^>]*disabled/,
    );
  });
});