import type { ApiResult } from './award_image_client';

/**
 * Pure retry and pacing rules for the award image worker. The service being offline
 * is normal: requests wait indefinitely under bounded exponential backoff with jitter.
 */

/** A request is failed for good after this many malformed responses in a row. */
export const MAX_PROTOCOL_FAILURES = 8;
/** Poll cadence never stretches past this, however long the remote queue is. */
export const MAX_POLL_DELAY_MS = 60_000;

/**
 * Delay before retry number `attempt` (1-based): initial * 2^(attempt-1), capped at max,
 * then scaled into [50%, 100%] by `rand` so many waiting jobs do not retry in lockstep.
 */
export function backoffDelayMs(attempt: number, initialMs: number, maxMs: number, rand: number): number {
  const n = Math.max(1, Math.floor(attempt));
  const base = Math.min(maxMs, initialMs * 2 ** Math.min(30, n - 1));
  const r = Math.min(1, Math.max(0, rand));
  return Math.max(1, Math.round(base * (0.5 + 0.5 * r)));
}

/**
 * Status poll delay: the active interval while running or near the front, stretched in
 * proportion to the remote queue depth while waiting behind other jobs.
 */
export function pollDelayMs(remoteStatus: string, queuedJobs: number, pollIntervalMs: number): number {
  if (remoteStatus !== 'queued') return pollIntervalMs;
  const factor = Math.max(1, Math.ceil(Math.max(0, queuedJobs) / 3));
  return Math.min(MAX_POLL_DELAY_MS, Math.max(pollIntervalMs, pollIntervalMs * factor));
}

/**
 * How the worker reacts to a failed call:
 * - offline: the service is unreachable or temporarily unavailable; back off service-wide.
 * - auth: the API key was refused; pause and surface it to admins, no tight retry loop.
 * - invalid: the request itself was rejected (422); permanent for this job.
 * - protocol: a malformed or unexpected response; retry this job with backoff, bounded.
 * - http: any other status; the caller decides per endpoint.
 */
export type FailureClass = 'offline' | 'auth' | 'invalid' | 'protocol' | 'http';

export function classifyFailure(result: Exclude<ApiResult<unknown>, { kind: 'ok' }>): FailureClass {
  if (result.kind === 'network') return 'offline';
  if (result.kind === 'protocol') return 'protocol';
  if (result.status === 401) return 'auth';
  if (result.status === 422) return 'invalid';
  if (result.status === 503 || result.status === 500 || result.status === 502 || result.status === 504) {
    return 'offline';
  }
  return 'http';
}

/** A short admin-facing description of a failed call (never carries credentials). */
export function describeFailure(result: Exclude<ApiResult<unknown>, { kind: 'ok' }>): {
  code: string;
  message: string;
} {
  if (result.kind === 'network') return { code: result.reason, message: result.message };
  if (result.kind === 'protocol') return { code: result.reason, message: 'unexpected response from the image service' };
  const code = result.error?.code ?? `http_${result.status}`;
  const message = result.error?.message ?? `HTTP ${result.status}`;
  return { code: code.slice(0, 64), message: message.slice(0, 500) };
}
