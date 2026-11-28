// A poll that cannot quietly give up. The Friend Awards hub waits on server work (a clip being
// labelled and transcribed, an alert sound being picked) and on other players (a new award
// arriving). The old pollers each stopped for good after one failed read or a fixed number of
// reads, so the page sat stale until the player left the tab and came back. This one:
//   * treats a failed (null) or throwing read as "try again next tick", never as "done";
//   * skips ticks while the panel is hidden without spending its read budget;
//   * rests (instead of dying) when the budget runs out, and wakes on `nudge()`, which the DOM
//     binder (pending_poll.ts) calls when the page regains focus or visibility;
//   * never overlaps two reads.
// Pure and DOM-free (timers and the clock are injectable) so a test drives it with fake timers.

export interface PollTimers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const realTimers: PollTimers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** Visible reads before a waiting poll rests; a nudge gives it a fresh budget. */
export const DEFAULT_MAX_READS = 600;
/** Nudges closer together than this are one nudge (focus + visibilitychange fire together). */
export const MIN_NUDGE_GAP_MS = 1500;

export interface PendingPollOptions<T> {
  intervalMs: number;
  /** The latest state, or null when the read failed (always retried, never fatal). */
  read(): Promise<T | null>;
  /** Apply a fresh read. Return true while something is still waiting on the server. */
  apply(state: T): boolean;
  /** False once the owning panel is gone for good: the poll stops. */
  alive(): boolean;
  /** False while the panel is hidden or detached: the tick is skipped and not counted. */
  canRead?(): boolean;
  maxReads?: number;
  timers?: PollTimers;
  /** Wall clock for the nudge rate limit, injected so this core stays deterministic. */
  now(): number;
}

export interface PendingPoll {
  /** Begin (or resume after resting) polling; a no-op while already running. */
  start(): void;
  /** Read now, with a fresh budget, and keep polling if still waiting. */
  nudge(): void;
  stop(): void;
  readonly running: boolean;
}

export function createPendingPoll<T>(opts: PendingPollOptions<T>): PendingPoll {
  const timers = opts.timers ?? realTimers;
  const now = opts.now;
  const maxReads = opts.maxReads ?? DEFAULT_MAX_READS;
  let handle: unknown = null;
  let stopped = false;
  let running = false;
  let inFlight = false;
  let reads = 0;
  let lastNudgeAt = Number.NEGATIVE_INFINITY;

  const clearTimer = (): void => {
    if (handle === null) return;
    timers.clear(handle);
    handle = null;
  };
  const schedule = (): void => {
    running = true;
    handle = timers.set(() => void tick(), opts.intervalMs);
  };
  const stop = (): void => {
    stopped = true;
    running = false;
    clearTimer();
  };

  async function tick(): Promise<void> {
    handle = null;
    if (stopped) return;
    if (!opts.alive()) return stop();
    if (inFlight || (opts.canRead && !opts.canRead())) return schedule();
    inFlight = true;
    reads++;
    let waiting = true;
    try {
      const state = await opts.read();
      if (stopped) return;
      if (!opts.alive()) return stop();
      if (state !== null) waiting = opts.apply(state);
    } catch {
      // A throwing reader or painter is a failed read: the next tick tries again.
    } finally {
      inFlight = false;
    }
    if (stopped) return;
    if (waiting && reads < maxReads) schedule();
    else running = false;
  }

  return {
    start() {
      if (stopped || running) return;
      reads = 0;
      schedule();
    },
    nudge() {
      if (stopped) return;
      const t = now();
      if (t - lastNudgeAt < MIN_NUDGE_GAP_MS) return;
      lastNudgeAt = t;
      clearTimer();
      reads = 0;
      void tick();
    },
    stop,
    get running() {
      return running;
    },
  };
}
