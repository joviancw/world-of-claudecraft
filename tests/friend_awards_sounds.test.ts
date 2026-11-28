// @vitest-environment jsdom
//
// My sounds tab (src/ui/friend_awards/sounds.ts) plus its pure cores and REST client:
// list, upload by file, error lines, delete, the labelling spinner and its poll.

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  parseUserSound,
  type UserSoundsSource,
  type UserSoundUploadResult,
  uploadFailureFromResponse,
  userSoundsClient,
} from '../src/net/friend_award_user_sounds_client';
import type { UserSoundView } from '../src/sim/friend_award_user_sound_rules';
import {
  FriendAwardsHub,
  type FriendAwardsHubHost,
  friendAwardsShellHtml,
} from '../src/ui/friend_awards';
import {
  clipSecondsText,
  pickRecorderMime,
  recorderAvailability,
  recordingIsOver,
  recordingSecondsLeft,
} from '../src/ui/friend_awards/sound_recorder_core';
import { hasPendingUserSounds, userSoundRowHtml } from '../src/ui/friend_awards/sounds_view_core';

const flush = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
};

const clip = (id: number, extra: Partial<UserSoundView> = {}): UserSoundView => ({
  id,
  name: `clip ${id}`,
  seconds: 3.24,
  labelStatus: 'ready',
  labels: ['applause'],
  transcript: '',
  audioUrl: `/api/friend-awards/user-sounds/${id}/audio`,
  ...extra,
});

function mount(opts: {
  sounds: Array<UserSoundView[] | null>;
  upload?: UserSoundUploadResult;
  userSounds?: boolean;
  renameFails?: boolean;
}) {
  let reads = 0;
  const calls: string[] = [];
  const source: UserSoundsSource = {
    base: '',
    list: async () => {
      const row = opts.sounds[Math.min(reads++, opts.sounds.length - 1)];
      return row === undefined ? [] : row;
    },
    upload: async (_blob, name) => {
      calls.push(`upload:${name}`);
      return opts.upload ?? { ok: true, sound: clip(9) };
    },
    remove: async (id) => {
      calls.push(`remove:${id}`);
      return true;
    },
    rename: async (id, name) => {
      calls.push(`rename:${id}:${name}`);
      return opts.renameFails ? null : name.trim();
    },
  };
  const host: FriendAwardsHubHost = {
    soundBase: '',
    signedIn: () => true,
    session: async () => null,
    catalog: async () => [],
    onIssued: () => {},
    ...(opts.userSounds === false ? {} : { userSounds: source }),
  };
  const root = document.createElement('div');
  root.innerHTML = friendAwardsShellHtml({ sounds: true });
  document.body.append(root);
  const hub = new FriendAwardsHub(root, host);
  const panel = root.querySelector<HTMLElement>('[data-fa-panel="sounds"]')!;
  return { hub, panel, calls, reads: () => reads };
}

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('My sounds tab', () => {
  it('lists the clips with name, length, and what they sound like', async () => {
    const { hub, panel } = mount({ sounds: [[clip(1), clip(2, { name: '' })]] });
    hub.show('sounds');
    await flush();
    const rows = panel.querySelectorAll('.fa-sound-row');
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain('clip 1');
    expect(rows[0].textContent).toContain('3.2');
    expect(rows[0].textContent).toContain('applause');
    expect(rows[1].textContent).toContain('Untitled clip');
    hub.dispose();
  });

  it('shows an empty line and the sign-in line when there is nothing to show', async () => {
    const { hub, panel } = mount({ sounds: [[]] });
    hub.show('sounds');
    await flush();
    expect(panel.textContent).toContain('You have not added any clips yet.');
    hub.dispose();
    const guest = mount({ sounds: [[]], userSounds: false });
    guest.hub.show('sounds');
    await flush();
    expect(guest.panel.querySelector('.fa-sound-row')).toBeNull();
    expect(guest.panel.textContent).toContain('Sign in');
    guest.hub.dispose();
  });

  it('uploads a chosen file under the typed name and refreshes the list', async () => {
    const { hub, panel, calls, reads } = mount({ sounds: [[], [clip(9)]] });
    hub.show('sounds');
    await flush();
    panel.querySelector<HTMLInputElement>('.fa-sound-name-input')!.value = ' big cheer ';
    const input = panel.querySelector<HTMLInputElement>('.fa-sound-file')!;
    Object.defineProperty(input, 'files', {
      value: [new File([new Uint8Array(4)], 'x.wav', { type: 'audio/wav' })],
    });
    input.dispatchEvent(new Event('change'));
    await flush();
    expect(calls).toEqual(['upload:big cheer']);
    expect(panel.textContent).toContain('Clip saved.');
    expect(panel.querySelectorAll('.fa-sound-row').length).toBe(1);
    expect(reads()).toBe(2);
    hub.dispose();
  });

  it('explains why an upload was refused', async () => {
    const { hub, panel } = mount({
      sounds: [[]],
      upload: { ok: false, reason: 'too_long' },
    });
    hub.show('sounds');
    await flush();
    const input = panel.querySelector<HTMLInputElement>('.fa-sound-file')!;
    Object.defineProperty(input, 'files', { value: [new File([new Uint8Array(4)], 'x.wav')] });
    input.dispatchEvent(new Event('change'));
    await flush();
    expect(panel.querySelector('.fa-sound-feedback')?.textContent).toBe(
      'That clip is longer than 10 seconds.',
    );
    hub.dispose();
  });

  it('deletes a clip and repaints', async () => {
    const { hub, panel, calls } = mount({ sounds: [[clip(1)], []] });
    hub.show('sounds');
    await flush();
    panel.querySelector<HTMLElement>('[data-sound-delete="1"]')!.click();
    await flush();
    expect(calls).toEqual(['remove:1']);
    expect(panel.querySelector('.fa-sound-row')).toBeNull();
    hub.dispose();
  });

  it('renames a clip inline, saves the cleaned name, and repaints', async () => {
    const { hub, panel, calls } = mount({ sounds: [[clip(1)], [clip(1, { name: 'new name' })]] });
    hub.show('sounds');
    await flush();
    panel.querySelector<HTMLElement>('[data-sound-rename="1"]')!.click();
    const input = panel.querySelector<HTMLInputElement>('[data-sound-rename-form="1"] input')!;
    expect(input.value).toBe('clip 1');
    input.value = '  new name ';
    panel.querySelector<HTMLElement>('[data-sound-rename-save="1"]')!.click();
    await flush();
    expect(calls).toEqual(['rename:1:new name']);
    expect(panel.textContent).toContain('Name saved.');
    expect(panel.querySelector('[data-sound-rename-form]')).toBeNull();
    expect(panel.querySelector('.fa-sound-name')?.textContent).toBe('new name');
    hub.dispose();
  });

  it('keeps the typed name when a label poll repaints the list mid-edit', async () => {
    vi.useFakeTimers();
    const { hub, panel } = mount({
      sounds: [[clip(1, { labelStatus: 'pending', labels: [] })], [clip(1)]],
    });
    hub.show('sounds');
    await vi.advanceTimersByTimeAsync(10);
    panel.querySelector<HTMLElement>('[data-sound-rename="1"]')!.click();
    const input = panel.querySelector<HTMLInputElement>('.fa-sound-rename-input')!;
    input.value = 'half typed';
    await vi.advanceTimersByTimeAsync(3100);
    expect(panel.querySelector('[data-fa-sound-label="pending"]')).toBeNull();
    expect(panel.querySelector<HTMLInputElement>('.fa-sound-rename-input')?.value).toBe(
      'half typed',
    );
    hub.dispose();
    vi.useRealTimers();
  });

  it('keeps the form open and says so when the rename fails', async () => {
    const { hub, panel, calls } = mount({ sounds: [[clip(1)]], renameFails: true });
    hub.show('sounds');
    await flush();
    panel.querySelector<HTMLElement>('[data-sound-rename="1"]')!.click();
    panel.querySelector<HTMLElement>('[data-sound-rename-save="1"]')!.click();
    await flush();
    expect(calls).toEqual(['rename:1:clip 1']);
    expect(panel.querySelector('[data-sound-rename-form="1"]')).not.toBeNull();
    expect(panel.textContent).toContain('The name could not be saved.');
    hub.dispose();
  });

  it('keeps polling while a clip is being labelled, then shows its labels', async () => {
    vi.useFakeTimers();
    const { hub, panel, reads } = mount({
      sounds: [[clip(1, { labelStatus: 'pending', labels: [] })], [clip(1)]],
    });
    hub.show('sounds');
    await vi.advanceTimersByTimeAsync(10);
    expect(panel.querySelector('[data-fa-sound-label="pending"]')).not.toBeNull();
    await vi.advanceTimersByTimeAsync(3100);
    expect(reads()).toBe(2);
    expect(panel.querySelector('[data-fa-sound-label="pending"]')).toBeNull();
    expect(panel.textContent).toContain('applause');
    // Settled: no further polling.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(reads()).toBe(2);
    hub.dispose();
  });

  it('retries a failed read on its own instead of waiting for a tab switch', async () => {
    vi.useFakeTimers();
    const { hub, panel, reads } = mount({ sounds: [null, null, [clip(1)]] });
    hub.show('sounds');
    await vi.advanceTimersByTimeAsync(10);
    expect(panel.querySelector('.fa-sound-row')).toBeNull();
    expect(panel.textContent).toContain('Try again');
    await vi.advanceTimersByTimeAsync(7000);
    expect(reads()).toBe(3);
    expect(panel.querySelectorAll('.fa-sound-row').length).toBe(1);
    hub.dispose();
  });

  it('keeps waiting on a slow clip past the old poll cap, and wakes on focus', async () => {
    vi.useFakeTimers();
    const pending = clip(1, { labelStatus: 'pending', labels: [] });
    const { hub, panel, reads } = mount({ sounds: [[pending]] });
    hub.show('sounds');
    await vi.advanceTimersByTimeAsync(3000 * 70);
    expect(reads()).toBeGreaterThan(61);
    expect(panel.querySelector('[data-fa-sound-label="pending"]')).not.toBeNull();
    hub.dispose();
  });

  it('re-reads right away when the window regains focus', async () => {
    vi.useFakeTimers();
    const { hub, reads } = mount({
      sounds: [[clip(1, { labelStatus: 'pending', labels: [] })]],
    });
    hub.show('sounds');
    await vi.advanceTimersByTimeAsync(10);
    expect(reads()).toBe(1);
    await vi.advanceTimersByTimeAsync(1600);
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(10);
    expect(reads()).toBe(2);
    hub.dispose();
  });

  it('stops polling when the tab is left', async () => {
    vi.useFakeTimers();
    const { hub, reads } = mount({
      sounds: [[clip(1, { labelStatus: 'pending', labels: [] })]],
    });
    hub.show('sounds');
    await vi.advanceTimersByTimeAsync(10);
    hub.show('browse');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(reads()).toBe(1);
    hub.dispose();
  });
});

describe('sounds view core', () => {
  it('shows what the clip says so the player knows its content', () => {
    const html = userSoundRowHtml(clip(1, { transcript: 'you got <b>rekt</b>' }));
    expect(html).toContain('data-fa-sound-says');
    expect(html).toContain('you got &lt;b&gt;rekt&lt;/b&gt;');
    expect(html).not.toContain('<b>rekt</b>');
    expect(userSoundRowHtml(clip(2))).not.toContain('data-fa-sound-says');
    // Still shown while labels are empty (a clip with only speech).
    expect(userSoundRowHtml(clip(3, { labels: [], transcript: 'hello' }))).toContain('hello');
  });

  it('escapes names and flags pending labels', () => {
    const html = userSoundRowHtml(clip(1, { name: '<img src=x onerror=1>', labels: [] }));
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
    expect(hasPendingUserSounds([clip(1), clip(2, { labelStatus: 'pending' })])).toBe(true);
    expect(hasPendingUserSounds([clip(1), clip(2, { labelStatus: 'failed' })])).toBe(false);
  });
});

describe('recorder core', () => {
  it('picks the first supported container, or none', () => {
    expect(pickRecorderMime((m) => m === 'audio/mp4')).toBe('audio/mp4');
    expect(pickRecorderMime((m) => m.startsWith('audio/webm'))).toBe('audio/webm;codecs=opus');
    expect(pickRecorderMime(() => false)).toBeNull();
  });

  it('says why recording cannot start', () => {
    const ok = {
      secureContext: true,
      hasMediaDevices: true,
      hasMediaRecorder: true,
      mime: 'audio/webm',
    };
    expect(recorderAvailability(ok)).toBe('ok');
    expect(recorderAvailability({ ...ok, secureContext: false, hasMediaDevices: false })).toBe(
      'insecure',
    );
    expect(recorderAvailability({ ...ok, hasMediaRecorder: false })).toBe('unsupported');
    expect(recorderAvailability({ ...ok, mime: null })).toBe('unsupported');
  });

  it('counts the time left and ends at the cap', () => {
    expect(recordingSecondsLeft(0)).toBe(10);
    expect(recordingSecondsLeft(9100)).toBe(1);
    expect(recordingSecondsLeft(12_000)).toBe(0);
    expect(recordingIsOver(9999)).toBe(false);
    expect(recordingIsOver(10_000)).toBe(true);
    expect(clipSecondsText(3.26)).toBe('3.3');
  });
});

describe('user sounds REST client', () => {
  it('parses a clip and rejects malformed rows', () => {
    expect(parseUserSound({ ...clip(3), labelStatus: 'weird' })?.labelStatus).toBe('pending');
    expect(parseUserSound({ id: 'x' })).toBeNull();
  });

  it('maps server codes to upload failures', () => {
    expect(uploadFailureFromResponse(413, undefined)).toBe('too_large');
    expect(uploadFailureFromResponse(400, 'friend_award.sound_too_long')).toBe('too_long');
    expect(uploadFailureFromResponse(400, 'friend_award.sound_invalid')).toBe('invalid');
    expect(uploadFailureFromResponse(503, 'friend_award.sound_unavailable')).toBe('failed');
  });

  it('posts the raw clip with the bearer token and the name in the query', async () => {
    const seen: Array<{ url: string; init: RequestInit }> = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen.push({ url, init });
      return new Response(JSON.stringify({ ok: true, sound: clip(5) }), { status: 200 });
    }) as unknown as typeof fetch;
    const client = userSoundsClient(() => ({ base: '', token: 'tok' }), fetchImpl);
    const blob = new Blob([new Uint8Array(3)]);
    const r = await client.upload(blob, 'big cheer & more');
    expect(r.ok).toBe(true);
    expect(seen[0].url).toBe('/api/friend-awards/user-sounds?name=big%20cheer%20%26%20more');
    expect(seen[0].init.method).toBe('POST');
    expect((seen[0].init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    expect(seen[0].init.body).toBe(blob);
    await client.remove(5);
    expect(seen[1].url).toBe('/api/friend-awards/user-sounds?id=5');
    expect(seen[1].init.method).toBe('DELETE');
  });

  it('renames with a PATCH carrying the id and name in the query', async () => {
    const seen: Array<{ url: string; init: RequestInit }> = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen.push({ url, init });
      return new Response(JSON.stringify({ ok: true, name: 'big cheer & more' }), { status: 200 });
    }) as unknown as typeof fetch;
    const client = userSoundsClient(() => ({ base: '', token: 'tok' }), fetchImpl);
    expect(await client.rename(5, 'big cheer & more')).toBe('big cheer & more');
    expect(seen[0].url).toBe('/api/friend-awards/user-sounds?id=5&name=big%20cheer%20%26%20more');
    expect(seen[0].init.method).toBe('PATCH');
    expect((seen[0].init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('turns network failures into values, never throws', async () => {
    const fetchImpl = (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    const client = userSoundsClient(() => ({ base: '', token: 't' }), fetchImpl);
    expect(await client.list()).toBeNull();
    expect(await client.upload(new Blob([]), '')).toEqual({ ok: false, reason: 'failed' });
    expect(await client.remove(1)).toBe(false);
    expect(await client.rename(1, 'x')).toBeNull();
  });
});
