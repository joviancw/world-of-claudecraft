import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ffmpegBinary,
  lastFfmpegTimeSeconds,
  loudnormFilter,
  parseLoudnormMeasure,
  sniffAudioContainer,
  TARGET_LUFS,
  transcodeUserClip,
} from '../server/friend_award_user_sound_audio';
import {
  cleanUserSoundName,
  cleanUserSoundTranscript,
  parseUserSoundCatalogId,
  USER_SOUND_NAME_MAX,
  userSoundCatalogId,
} from '../src/sim/friend_award_user_sound_rules';

/** A mono 8 kHz 16-bit PCM WAV of a sine tone, built in memory. */
function sineWav(seconds: number, amplitude = 12000): Buffer {
  const rate = 8000;
  const samples = Math.round(seconds * rate);
  const data = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) {
    data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * amplitude), i * 2);
  }
  const head = Buffer.alloc(44);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVEfmt ', 8, 'latin1');
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36, 'latin1');
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

describe('user clip rules', () => {
  it('round-trips the catalog id and rejects look-alikes', () => {
    expect(userSoundCatalogId(12)).toBe('user-12');
    expect(parseUserSoundCatalogId('user-12')).toBe(12);
    for (const bad of ['user-0', 'user-', 'user-1a', 'tavern-3', 'user--4', ' user-5']) {
      expect(parseUserSoundCatalogId(bad)).toBeNull();
    }
  });

  it('cleans names: control chars, spacing, length', () => {
    expect(cleanUserSoundName('  big \n\t  cheer\u0000 ')).toBe('big cheer');
    expect(cleanUserSoundName('')).toBe('');
    expect(Array.from(cleanUserSoundName('x'.repeat(200))).length).toBe(USER_SOUND_NAME_MAX);
  });
});

describe('sniffAudioContainer', () => {
  it('accepts the allow-listed audio signatures', () => {
    expect(sniffAudioContainer(sineWav(0.1))).toBe('wav');
    expect(sniffAudioContainer(Buffer.from('OggS\0\0\0\0\0\0\0\0\0\0', 'latin1'))).toBe('ogg');
    expect(sniffAudioContainer(Buffer.from('fLaC\0\0\0\0\0\0\0\0', 'latin1'))).toBe('flac');
    expect(sniffAudioContainer(Buffer.from('ID3\x04\0\0\0\0\0\0\0\0', 'latin1'))).toBe('mp3');
    expect(sniffAudioContainer(Buffer.from('\0\0\0\x20ftypM4A \0\0', 'latin1'))).toBe('mp4');
    expect(sniffAudioContainer(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(
      'webm',
    );
  });

  it('rejects scripts, images, playlists, and tiny buffers', () => {
    expect(sniffAudioContainer(Buffer.from('#!/bin/sh\nrm -rf /\n'))).toBeNull();
    expect(sniffAudioContainer(Buffer.from('#EXTM3U\nfile:///etc/passwd\n'))).toBeNull();
    expect(sniffAudioContainer(Buffer.from('ffconcat version 1.0\nfile /etc/passwd\n'))).toBeNull();
    expect(
      sniffAudioContainer(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0])),
    ).toBeNull();
    expect(sniffAudioContainer(Buffer.from('RIFF'))).toBeNull();
  });
});

describe('lastFfmpegTimeSeconds', () => {
  it('reads the final time stamp across carriage-return updates', () => {
    const err = 'size=  8kB time=00:00:01.20 bitrate=\rsize= 20kB time=00:01:02.50 bitrate=\r';
    expect(lastFfmpegTimeSeconds(err)).toBeCloseTo(62.5, 5);
    expect(lastFfmpegTimeSeconds('nothing here')).toBeNull();
  });
});

describe('cleanUserSoundTranscript', () => {
  it('collapses whitespace, drops control characters and clamps the length', () => {
    expect(cleanUserSoundTranscript('  hello \n\u0007  world ')).toBe('hello world');
    expect(cleanUserSoundTranscript('x'.repeat(500))).toHaveLength(200);
    expect(cleanUserSoundTranscript(undefined)).toBe('');
    expect(cleanUserSoundTranscript(42)).toBe('');
  });
});

describe('loudness equalizing', () => {
  const block = `[Parsed_loudnorm_0 @ 0x1]\n{\n\t"input_i" : "-31.40",\n\t"input_tp" : "-18.20",\n\t"input_lra" : "0.10",\n\t"input_thresh" : "-41.40",\n\t"output_i" : "-15.10",\n\t"target_offset" : "0.10"\n}\n`;

  it('reads the loudnorm analysis block ffmpeg prints', () => {
    expect(parseLoudnormMeasure(block)).toEqual({
      input_i: '-31.4',
      input_tp: '-18.2',
      input_lra: '0.1',
      input_thresh: '-41.4',
      target_offset: '0.1',
    });
  });

  it('rejects silence (-inf) and junk so the encode falls back to one-pass', () => {
    expect(parseLoudnormMeasure(block.replace('-31.40', '-inf'))).toBeNull();
    expect(parseLoudnormMeasure('no json here')).toBeNull();
    expect(parseLoudnormMeasure('{ not json }')).toBeNull();
  });

  it('targets the library loudness, linear when measured', () => {
    expect(TARGET_LUFS).toBe(-15);
    expect(loudnormFilter(null)).toBe('loudnorm=I=-15:TP=-1.5:LRA=11');
    const f = loudnormFilter(parseLoudnormMeasure(block));
    expect(f).toContain('measured_I=-31.4');
    expect(f).toContain('linear=true');
  });
});

const hasFfmpeg = ffmpegBinary() !== 'ffmpeg' && fs.existsSync(ffmpegBinary());

describe.skipIf(!hasFfmpeg)('transcodeUserClip (real ffmpeg)', () => {
  it('re-encodes a short wav to an mp3 and reports its length', async () => {
    const r = await transcodeUserClip(sineWav(2));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.seconds).toBeGreaterThan(1.8);
    expect(r.seconds).toBeLessThan(2.4);
    expect(sniffAudioContainer(r.mp3)).toBe('mp3');
  }, 30_000);

  it('accepts a clip of exactly the cap', async () => {
    const r = await transcodeUserClip(sineWav(10));
    expect(r.ok).toBe(true);
  }, 30_000);

  it('rejects a clip over the cap', async () => {
    const r = await transcodeUserClip(sineWav(15));
    expect(r).toEqual({ ok: false, reason: 'too_long' });
  }, 30_000);

  it('rejects bytes that merely start like a wav', async () => {
    const fake = Buffer.concat([sineWav(0.1).subarray(0, 12), Buffer.from('not audio at all')]);
    const r = await transcodeUserClip(fake);
    expect(r.ok).toBe(false);
  }, 30_000);

  it('rejects non-audio bytes without spawning anything', async () => {
    expect(
      await transcodeUserClip(Buffer.from('ffconcat version 1.0\nfile /etc/passwd\n')),
    ).toEqual({
      ok: false,
      reason: 'unsupported',
    });
  });

  /** Integrated loudness (LUFS) of an mp3, measured by ffmpeg's ebur128 filter. */
  function lufs(mp3: Buffer): number {
    const run = spawnSync(
      ffmpegBinary(),
      ['-nostdin', '-nostats', '-i', 'pipe:0', '-af', 'ebur128', '-f', 'null', '-'],
      { input: mp3, encoding: 'utf8' },
    );
    const matches = [...run.stderr.matchAll(/I:\s+(-?\d+(?:\.\d+)?) LUFS/g)];
    return Number(matches[matches.length - 1][1]);
  }

  it('brings a quiet take and a loud take to the same loudness', async () => {
    const quiet = await transcodeUserClip(sineWav(3, 300));
    const loud = await transcodeUserClip(sineWav(3, 28000));
    expect(quiet.ok && loud.ok).toBe(true);
    if (!quiet.ok || !loud.ok) return;
    expect(Math.abs(lufs(quiet.mp3) - TARGET_LUFS)).toBeLessThan(2);
    expect(Math.abs(lufs(loud.mp3) - TARGET_LUFS)).toBeLessThan(2);
  }, 60_000);

  it('still encodes pure silence instead of failing', async () => {
    const r = await transcodeUserClip(sineWav(1, 0));
    expect(r.ok).toBe(true);
  }, 30_000);
});
