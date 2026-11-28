// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import {
  inboxCursorKeyForCharacter,
  inboxCursorKeyForUsername,
  readAccountInboxCursor,
  writeAccountInboxCursor,
  writeInboxCursor,
} from '../src/ui/custom_award_inbox_cursor';

afterEach(() => {
  localStorage.clear();
});

describe('readAccountInboxCursor', () => {
  it('uses the highest value across account and legacy per-character keys', () => {
    writeInboxCursor(inboxCursorKeyForUsername('alice'), 5);
    writeInboxCursor(inboxCursorKeyForCharacter(2), 8);
    expect(readAccountInboxCursor('alice', 2)).toBe(8);
    expect(readAccountInboxCursor('alice')).toBe(5);
  });
});

describe('writeAccountInboxCursor', () => {
  it('keeps shell and in-game keys in sync', () => {
    writeAccountInboxCursor('alice', 12, 2);
    expect(localStorage.getItem(inboxCursorKeyForUsername('alice'))).toBe('12');
    expect(localStorage.getItem(inboxCursorKeyForCharacter(2))).toBe('12');
  });
});
describe('hasAccountInboxCursor', () => {
  it('is false on a fresh browser and true once either key was stored', async () => {
    const { hasAccountInboxCursor } = await import('../src/ui/custom_award_inbox_cursor');
    expect(hasAccountInboxCursor('alice', 2)).toBe(false);
    writeInboxCursor(inboxCursorKeyForCharacter(2), 0);
    expect(hasAccountInboxCursor('alice', 2)).toBe(true);
    expect(hasAccountInboxCursor('alice')).toBe(false);
    writeAccountInboxCursor('alice', 0);
    expect(hasAccountInboxCursor('alice')).toBe(true);
  });
});
