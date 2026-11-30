/**
 * Award Image API v1 wire shapes (openapi.json at the repo root is the contract) and
 * strict validators for every response body the Windows service can send. Anything
 * that does not match is treated as a protocol error, never trusted.
 */

export type RemoteJobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'acknowledged';

export interface AwardImageHealth {
  status: 'ok';
  apiVersion: '1';
  generatorReady: boolean;
  acceptingJobs: boolean;
  queuedJobs: number;
  runningJobs: number;
}

export interface AwardImageError {
  code: string;
  message: string;
  retryable: boolean;
}

export interface AwardImageMetadata {
  contentType: 'image/png';
  width: number;
  height: number;
  sizeBytes: number;
  sha256: string;
}

export interface AwardImageJobStatus {
  requestId: string;
  status: RemoteJobStatus;
  attempts: number;
  error: AwardImageError | null;
  image: AwardImageMetadata | null;
}

export interface AwardImageCreateJob {
  request_id: string;
  award_id: string;
  title: string;
  description: string;
}

export const AWARD_IMAGE_LIMITS = {
  awardIdMax: 128,
  titleMax: 200,
  descriptionMax: 1000,
} as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA256_LOWER_RE = /^[0-9a-f]{64}$/;
const REMOTE_STATUSES: ReadonlySet<string> = new Set([
  'queued',
  'running',
  'completed',
  'failed',
  'acknowledged',
]);

export function isRequestUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID_RE.test(v);
}

export function isSha256Hex(v: unknown): v is string {
  return typeof v === 'string' && SHA256_LOWER_RE.test(v);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function nonNegInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
}

function posInt(v: unknown): v is number {
  return nonNegInt(v) && v > 0;
}

export function parseRemoteStatus(v: unknown): RemoteJobStatus | null {
  return typeof v === 'string' && REMOTE_STATUSES.has(v) ? (v as RemoteJobStatus) : null;
}

export function parseHealth(body: unknown): AwardImageHealth | null {
  if (!isRecord(body)) return null;
  if (body.status !== 'ok' || body.api_version !== '1') return null;
  if (typeof body.generator_ready !== 'boolean' || typeof body.accepting_jobs !== 'boolean') {
    return null;
  }
  if (!nonNegInt(body.queued_jobs) || !nonNegInt(body.running_jobs)) return null;
  return {
    status: 'ok',
    apiVersion: '1',
    generatorReady: body.generator_ready,
    acceptingJobs: body.accepting_jobs,
    queuedJobs: body.queued_jobs,
    runningJobs: body.running_jobs,
  };
}

export function parseErrorBody(body: unknown): AwardImageError | null {
  if (!isRecord(body)) return null;
  if (typeof body.code !== 'string' || typeof body.message !== 'string') return null;
  if (typeof body.retryable !== 'boolean') return null;
  return {
    code: body.code.slice(0, 64),
    message: body.message.slice(0, 500),
    retryable: body.retryable,
  };
}

export function parseImageMetadata(body: unknown): AwardImageMetadata | null {
  if (!isRecord(body)) return null;
  if (body.content_type !== 'image/png') return null;
  if (!posInt(body.width) || !posInt(body.height) || !posInt(body.size_bytes)) return null;
  if (!isSha256Hex(body.sha256)) return null;
  return {
    contentType: 'image/png',
    width: body.width,
    height: body.height,
    sizeBytes: body.size_bytes,
    sha256: body.sha256,
  };
}

function sameRequest(v: unknown, expected: string): boolean {
  return isRequestUuid(v) && v.toLowerCase() === expected.toLowerCase();
}

/** POST /jobs 200/202 body, only when it names the request we sent. */
export function parseCreateJob(
  body: unknown,
  expectedRequestId: string,
): { status: RemoteJobStatus } | null {
  if (!isRecord(body) || !sameRequest(body.request_id, expectedRequestId)) return null;
  const status = parseRemoteStatus(body.status);
  return status ? { status } : null;
}

export function parseJobStatus(
  body: unknown,
  expectedRequestId: string,
): AwardImageJobStatus | null {
  if (!isRecord(body) || !sameRequest(body.request_id, expectedRequestId)) return null;
  const status = parseRemoteStatus(body.status);
  if (!status || !nonNegInt(body.attempts)) return null;
  let error: AwardImageError | null = null;
  if (body.error !== null && body.error !== undefined) {
    error = parseErrorBody(body.error);
    if (!error) return null;
  }
  let image: AwardImageMetadata | null = null;
  if (body.image !== null && body.image !== undefined) {
    image = parseImageMetadata(body.image);
    if (!image) return null;
  }
  if (status === 'completed' && !image) return null;
  return { requestId: expectedRequestId, status, attempts: body.attempts, error, image };
}

export function parseAcknowledge(body: unknown, expectedRequestId: string): boolean {
  return isRecord(body) && sameRequest(body.request_id, expectedRequestId) && body.status === 'acknowledged';
}

function clip(text: string, max: number): string {
  const chars = Array.from(text.trim());
  return chars.length > max ? chars.slice(0, max).join('').trimEnd() : chars.join('');
}

/**
 * The exact payload for one request. Built once from the stored snapshot so every
 * retry sends identical input under the same UUID. An award with no description
 * sends its title instead (the contract requires at least one character).
 */
export function buildCreateJobPayload(input: {
  requestId: string;
  awardId: string;
  title: string;
  description: string;
}): AwardImageCreateJob {
  const title = clip(input.title, AWARD_IMAGE_LIMITS.titleMax);
  const description = clip(input.description, AWARD_IMAGE_LIMITS.descriptionMax);
  return {
    request_id: input.requestId.toLowerCase(),
    award_id: clip(input.awardId, AWARD_IMAGE_LIMITS.awardIdMax),
    title,
    description: description || title,
  };
}
