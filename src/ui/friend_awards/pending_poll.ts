// DOM binder for the hub's pending polls (pending_poll_core.ts): the poll is nudged to read
// right away when the page becomes visible, the window regains focus, or the network returns,
// which is exactly the "click off the screen and back on" the player used to do by hand.

import { createPendingPoll, type PendingPoll, type PendingPollOptions } from './pending_poll_core';

/** True while the element is on screen: attached and not inside a `hidden` ancestor (the
 *  website hides inactive views and tab panels this way; the in-game window does too). */
export function elementShowing(el: Element): boolean {
  return el.isConnected && el.closest('[hidden]') === null;
}

export function startPendingPoll<T>(opts: Omit<PendingPollOptions<T>, 'now'>): PendingPoll {
  const pageVisible = (): boolean => document.visibilityState !== 'hidden';
  const poll = createPendingPoll<T>({
    ...opts,
    now: Date.now,
    canRead: () => pageVisible() && (opts.canRead ? opts.canRead() : true),
  });
  const wake = (): void => {
    if (pageVisible() && (opts.canRead ? opts.canRead() : true)) poll.nudge();
  };
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('focus', wake);
  window.addEventListener('online', wake);
  return {
    start: () => poll.start(),
    nudge: () => poll.nudge(),
    stop() {
      poll.stop();
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('focus', wake);
      window.removeEventListener('online', wake);
    },
    get running() {
      return poll.running;
    },
  };
}
