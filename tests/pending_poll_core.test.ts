import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createPendingPoll,
  MIN_NUDGE_GAP_MS,
  type PendingPollOptions,
} from '../src/ui/friend_awards/pending_poll_core';

afterEach(() => vi.useRealTimers());

function make<T>(
  over: Partial<PendingPollOptions<T>> & Pick<PendingPollOptions<T>, 'read' | 'apply'>,
) {
  let clock = 0;
  const poll = createPendingPoll<T>({
    intervalMs: 1000,
    alive: () => true,
    now: () => clock,
    ...over,
  });
  return { poll, advanceClock: (ms: number) => (clock += ms) };
}

describe('createPendingPoll', () => {
  it('polls until the server work is settled, then rests', async () => {
    vi.useFakeTimers();
    let n = 0;
    const read = vi.fn(async () => ++n);
    const { poll } = make<number>({ read, apply: (v) => v < 3 });
    poll.start();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(read).toHaveBeenCalledTimes(3);
    expect(poll.running).toBe(false);
  });

  it('keeps retrying after a null or throwing read instead of giving up', async () => {
    vi.useFakeTimers();
    const results: Array<number | null | Error> = [null, new Error('net'), null, 1];
    const read = vi.fn(async () => {
      const r = results.shift() as number | null | Error;
      if (r instanceof Error) throw r;
      return r;
    });
    const applied: number[] = [];
    const { poll } = make<number>({
      read,
      apply: (v) => {
        applied.push(v);
        return false;
      },
    });
    poll.start();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(read).toHaveBeenCalledTimes(4);
    expect(applied).toEqual([1]);
  });

  it('rests when the budget runs out and a nudge resumes it', async () => {
    vi.useFakeTimers();
    const read = vi.fn(async () => 1);
    const { poll, advanceClock } = make<number>({ read, apply: () => true, maxReads: 3 });
    poll.start();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(read).toHaveBeenCalledTimes(3);
    expect(poll.running).toBe(false);
    advanceClock(MIN_NUDGE_GAP_MS + 1);
    poll.nudge();
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(5000);
    expect(read).toHaveBeenCalledTimes(6);
  });

  it('does not spend budget while the panel cannot be read', async () => {
    vi.useFakeTimers();
    let visible = false;
    const read = vi.fn(async () => 1);
    const { poll } = make<number>({
      read,
      apply: () => true,
      maxReads: 2,
      canRead: () => visible,
    });
    poll.start();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(read).not.toHaveBeenCalled();
    expect(poll.running).toBe(true);
    visible = true;
    await vi.advanceTimersByTimeAsync(5000);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('stops for good when the panel is no longer alive', async () => {
    vi.useFakeTimers();
    let alive = true;
    const read = vi.fn(async () => 1);
    const { poll } = make<number>({ read, apply: () => true, alive: () => alive });
    poll.start();
    await vi.advanceTimersByTimeAsync(1000);
    alive = false;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(read).toHaveBeenCalledTimes(1);
    poll.start();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('stop is final and ignores a read that lands afterwards', async () => {
    vi.useFakeTimers();
    let release: (v: number) => void = () => {};
    const read = vi.fn(() => new Promise<number>((res) => (release = res)));
    const apply = vi.fn(() => true);
    const { poll } = make<number>({ read, apply });
    poll.start();
    await vi.advanceTimersByTimeAsync(1000);
    poll.stop();
    release(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(apply).not.toHaveBeenCalled();
    poll.start();
    expect(poll.running).toBe(false);
  });

  it('never overlaps two reads', async () => {
    vi.useFakeTimers();
    let concurrent = 0;
    let peak = 0;
    const read = vi.fn(async () => {
      concurrent++;
      peak = Math.max(peak, concurrent);
      await new Promise((r) => setTimeout(r, 3500));
      concurrent--;
      return 1;
    });
    const { poll, advanceClock } = make<number>({ read, apply: () => true });
    poll.start();
    await vi.advanceTimersByTimeAsync(1000);
    advanceClock(MIN_NUDGE_GAP_MS + 1);
    poll.nudge();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(peak).toBe(1);
  });

  it('collapses nudges that arrive together (focus plus visibilitychange)', async () => {
    vi.useFakeTimers();
    const read = vi.fn(async () => 1);
    const { poll } = make<number>({ read, apply: () => false });
    poll.nudge();
    poll.nudge();
    poll.nudge();
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(1);
  });
});
