import { describe, expect, it } from 'vitest';
import { parseLabelerStdout } from '../server/friend_award_user_sound_job';

describe('parseLabelerStdout', () => {
  it('reads labels and the spoken transcript from the last JSON line', () => {
    const out = [
      'loading model',
      JSON.stringify({ labels: ['applause'], seconds: 2, transcript: '  you  did it ' }),
    ].join('\n');
    expect(parseLabelerStdout(out)).toEqual({ labels: ['applause'], transcript: 'you did it' });
  });

  it('treats a labeler without a transcript field as no speech', () => {
    expect(parseLabelerStdout('{"labels":["bell"]}')).toEqual({ labels: ['bell'], transcript: '' });
  });

  it('returns null for missing or malformed output', () => {
    expect(parseLabelerStdout('no json')).toBeNull();
    expect(parseLabelerStdout('{"labels": 3}')).toBeNull();
    expect(parseLabelerStdout('{oops')).toBeNull();
  });
});
