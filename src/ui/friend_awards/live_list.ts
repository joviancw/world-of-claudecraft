// Keeps a read-only list (Earned, Given out) current while its tab is open: a new award from
// another player appears without the player leaving the tab and coming back. Repaints only
// when the server data actually changed, pauses while hidden, and re-reads on focus.

import { elementShowing, startPendingPoll } from './pending_poll';

/** Slow on purpose: nothing is pending here, this only picks up other players' changes. */
export const LIVE_LIST_POLL_MS = 15_000;
const LIVE_LIST_MAX_READS = 240;

export interface LiveListOptions<T> {
  panel: HTMLElement;
  read(): Promise<T | null>;
  render(data: T): void;
  /** What the list is already showing (null when the first read failed). */
  initial: T | null;
}

/** Returns a stop function. A failed read is retried, never fatal. */
export function keepListFresh<T>(opts: LiveListOptions<T>): () => void {
  let shown = opts.initial === null ? null : JSON.stringify(opts.initial);
  const poll = startPendingPoll<T>({
    intervalMs: LIVE_LIST_POLL_MS,
    read: opts.read,
    apply: (data) => {
      const sig = JSON.stringify(data);
      if (sig !== shown) {
        shown = sig;
        opts.render(data);
      }
      return true;
    },
    alive: () => true,
    canRead: () => elementShowing(opts.panel),
    maxReads: LIVE_LIST_MAX_READS,
  });
  poll.start();
  return () => poll.stop();
}
