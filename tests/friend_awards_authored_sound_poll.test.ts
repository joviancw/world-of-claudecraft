// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import {
  patchTemplateSoundPickIndicators,
  pruneEmptyFriendAwardIssueWaits,
  setFriendAwardIssueControlPending,
  templateSoundPickUiBehind,
} from '../src/ui/custom_award_sound_pick_status';
import { templateAuthoredListCardHtml } from '../src/ui/friend_awards/catalog_cards';
import type { CustomAwardTemplateView } from '../src/world_api/deeds';

const row = (status: CustomAwardTemplateView['alertSoundStatus']): CustomAwardTemplateView =>
  ({
    id: 9,
    title: 'Brave',
    description: 'd',
    isPublic: false,
    defaultVisibility: 'secret',
    maxGrants: null,
    grantsUsed: 0,
    exhausted: false,
    createdAt: 1,
    alertSoundStatus: status,
  }) as CustomAwardTemplateView;

afterEach(() => {
  document.body.innerHTML = '';
});

describe('authored sound pick polling', () => {
  it('detects stale picking UI after the server marks a clip ready', () => {
    const root = document.createElement('div');
    root.innerHTML = templateAuthoredListCardHtml(row('pending'));
    document.body.append(root);
    expect(templateSoundPickUiBehind(root, [row('ready')])).toBe(true);
    patchTemplateSoundPickIndicators(root, [row('ready')]);
    root.querySelector('[data-fa-sound="pending"]')?.remove();
    expect(templateSoundPickUiBehind(root, [row('ready')])).toBe(false);
    const issue = root.querySelector<HTMLButtonElement>('[data-fa-action="issue"]');
    expect(issue?.disabled).toBe(false);
    expect(issue?.getAttribute('aria-busy')).toBeNull();
  });

  it('treats a spinner wrap on Issue as stale until patched', () => {
    const root = document.createElement('div');
    root.innerHTML = templateAuthoredListCardHtml(row('pending'));
    document.body.append(root);
    const actions = root.querySelector('.fa-authored-actions');
    const issue = actions?.querySelector<HTMLButtonElement>('[data-fa-action="issue"]');
    expect(issue).not.toBeNull();
    if (!issue || !actions) return;
    const wrap = document.createElement('span');
    wrap.className = 'custom-award-issue-sound-wait';
    wrap.append(document.createElement('span'), issue);
    actions.insertBefore(wrap, actions.firstChild);
    expect(templateSoundPickUiBehind(root, [row('ready')])).toBe(true);
    patchTemplateSoundPickIndicators(root, [row('ready')]);
    expect(root.querySelector('.custom-award-issue-sound-wait')).toBeNull();
    expect(actions.querySelector<HTMLButtonElement>('[data-fa-action="issue"]')?.disabled).toBe(
      false,
    );
  });

  it('wraps pending Issue in place on the actions row', () => {
    const root = document.createElement('div');
    root.innerHTML = templateAuthoredListCardHtml(row('pending'));
    document.body.append(root);
    const actions = root.querySelector('.fa-authored-actions');
    const issue = actions?.querySelector<HTMLButtonElement>('[data-fa-action="issue"]');
    expect(issue).not.toBeNull();
    if (!issue || !actions) return;
    setFriendAwardIssueControlPending(document, issue, true);
    expect(actions.contains(issue)).toBe(true);
    expect(actions.querySelector('.custom-award-issue-sound-wait')).not.toBeNull();
    expect(actions.querySelector('[data-fa-action="edit"]')).not.toBeNull();
  });

  it('prunes spinner-only wraps and leaves a sibling Issue button', () => {
    const root = document.createElement('div');
    root.innerHTML = templateAuthoredListCardHtml(row('ready'));
    document.body.append(root);
    const actions = root.querySelector('.fa-authored-actions');
    const issue = actions?.querySelector<HTMLButtonElement>('[data-fa-action="issue"]');
    expect(issue).not.toBeNull();
    if (!issue || !actions) return;
    const orphan = document.createElement('span');
    orphan.className = 'custom-award-issue-sound-wait';
    orphan.append(document.createElement('span'));
    actions.insertBefore(orphan, issue);
    pruneEmptyFriendAwardIssueWaits(root);
    expect(root.querySelector('.custom-award-issue-sound-wait')).toBeNull();
    expect(actions.contains(issue)).toBe(true);
  });
});
