import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { parsePickSoundStdout } from '../server/friend_award_sound_job';

describe('parsePickSoundStdout', () => {
  it('parses clean JSON', () => {
    expect(parsePickSoundStdout('{"sound_id":"bruh","file":"audio/bruh.mp3","score":9}')).toEqual({
      sound_id: 'bruh',
      file: 'audio/bruh.mp3',
      score: 9,
    });
  });

  it('extracts JSON from noisy stdout', () => {
    expect(
      parsePickSoundStdout('loading...\n{"sound_id":"nice","file":"audio/nice.mp3"}\n'),
    ).toEqual({ sound_id: 'nice', file: 'audio/nice.mp3' });
  });

  it('returns null on garbage', () => {
    expect(parsePickSoundStdout('')).toBeNull();
    expect(parsePickSoundStdout('not json')).toBeNull();
  });
});
describe('enqueueTemplateSoundPick', () => {
  async function runPick(opts: { used: string[]; picked: string }) {
    const fs = await import('node:fs/promises');
    const os = await import('node:os');
    const path = await import('node:path');
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fa-sound-'));
    await fs.mkdir(path.join(dir, 'audio'), { recursive: true });
    await fs.writeFile(path.join(dir, 'audio', 'bruh.mp3'), 'x');
    const spawnMock = vi.fn(() => {
      const child = new EventEmitter() as EventEmitter & {
        stdout: EventEmitter;
        stderr: EventEmitter;
      };
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      setTimeout(() => {
        child.stdout.emit('data', `{"sound_id":"${opts.picked}","file":"audio/bruh.mp3"}`);
        child.emit('close', 0);
      }, 0);
      return child;
    });
    const bust = vi.fn();
    vi.resetModules();
    vi.doMock('node:child_process', () => ({ spawn: spawnMock }));
    vi.doMock('../server/custom_award_catalog_cache', () => ({ bustCustomAwardCatalog: bust }));
    vi.doMock('../server/friend_award_sound_config', () => ({
      friendAwardSoundConfig: () => ({
        enabled: true,
        mystantsDir: dir,
        storageDir: path.join(dir, 'out'),
        pickScriptPath: path.join(dir, 'pick_sound.py'),
      }),
    }));
    const job = await import('../server/friend_award_sound_job');
    const statuses: string[] = [];
    const templates = {
      listUsedAlertSoundIds: vi.fn(async () => opts.used),
      setAlertSoundStatus: async (_id: number, status: string) => {
        statuses.push(status);
      },
    };
    job.enqueueTemplateSoundPick(templates as never, 9, 'Biggest Loser', 'Lost every duel');
    for (let i = 0; i < 50 && statuses.length < 2; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    const env = (
      spawnMock.mock.calls[0] as unknown as [string, string[], { env: Record<string, string> }]
    )[2].env;
    vi.doUnmock('node:child_process');
    vi.doUnmock('../server/custom_award_catalog_cache');
    vi.doUnmock('../server/friend_award_sound_config');
    await fs.rm(dir, { recursive: true, force: true });
    return { job, statuses, env, bust, templates };
  }

  it('hands the description and the already-used sounds to the script, then busts the catalog', async () => {
    const { job, statuses, env, bust, templates } = await runPick({
      used: ['wow', 'sadtrombone'],
      picked: 'bruh',
    });
    expect(statuses).toEqual(['pending', 'ready']);
    expect(env[job.PICK_DESCRIPTION_ENV]).toBe('Lost every duel');
    expect(env[job.PICK_USED_SOUNDS_ENV]).toBe('wow,sadtrombone');
    expect(templates.listUsedAlertSoundIds).toHaveBeenCalledWith(9);
    expect(bust).toHaveBeenCalled();
  });

  it('refuses to store a sound another award already owns (an old script that ignores the list)', async () => {
    const { statuses } = await runPick({ used: ['bruh'], picked: 'bruh' });
    expect(statuses).toEqual(['pending', 'failed']);
  });
});
