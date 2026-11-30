import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';

/**
 * Durable queue of award image requests to the Windows Award Image service, plus the
 * stored PNGs. Rows survive restarts; a worker claims one due row at a time with
 * FOR UPDATE SKIP LOCKED plus a lease token, and every write-back is conditioned on
 * that token so a stale or concurrent worker can never clobber a newer state.
 * Images live in Postgres (like account portraits), so the nightly pg_dump backs them up.
 */

export const AWARD_IMAGE_LOCAL_STATUSES = [
  'waiting',
  'submitted',
  'remote_queued',
  'remote_running',
  'downloading',
  'stored',
  'ack_pending',
  'completed',
  'failed',
] as const;
export type AwardImageLocalStatus = (typeof AWARD_IMAGE_LOCAL_STATUSES)[number];

/** Template-side reference: 'none' marks awards created before (or without) the service. */
export type AwardImageTemplateStatus = 'none' | 'pending' | 'ready' | 'failed';

const STATUS_LIST = AWARD_IMAGE_LOCAL_STATUSES.map((s) => `'${s}'`).join(', ');

/** Appended to the custom award templates migration (runs after that table exists). */
export const AWARD_IMAGE_SCHEMA = `
CREATE TABLE IF NOT EXISTS friend_award_image_requests (
  id BIGSERIAL PRIMARY KEY,
  realm TEXT NOT NULL,
  request_id UUID NOT NULL UNIQUE,
  template_id BIGINT REFERENCES custom_award_templates(id) ON DELETE SET NULL,
  award_ref TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  local_status TEXT NOT NULL DEFAULT 'waiting',
  remote_status TEXT,
  submit_attempts INT NOT NULL DEFAULT 0,
  poll_attempts INT NOT NULL DEFAULT 0,
  download_attempts INT NOT NULL DEFAULT 0,
  ack_attempts INT NOT NULL DEFAULT 0,
  protocol_failures INT NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  lease_token UUID,
  lease_until TIMESTAMPTZ,
  last_error_code TEXT,
  last_error TEXT,
  last_error_at TIMESTAMPTZ,
  image_sha256 TEXT,
  image_width INT,
  image_height INT,
  image_bytes INT,
  submitted_at TIMESTAMPTZ,
  stored_at TIMESTAMPTZ,
  acknowledged_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS friend_award_image_requests_template
  ON friend_award_image_requests (template_id) WHERE template_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS friend_award_image_requests_due
  ON friend_award_image_requests (realm, next_attempt_at)
  WHERE local_status NOT IN ('completed', 'failed');
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'friend_award_image_requests_status_check'
      AND conrelid = 'friend_award_image_requests'::regclass
  ) THEN
    ALTER TABLE friend_award_image_requests
      ADD CONSTRAINT friend_award_image_requests_status_check
      CHECK (local_status IN (${STATUS_LIST}));
  END IF;
END$$;
CREATE TABLE IF NOT EXISTS friend_award_images (
  request_id UUID PRIMARY KEY REFERENCES friend_award_image_requests(request_id),
  png BYTEA NOT NULL,
  sha256 TEXT NOT NULL,
  width INT NOT NULL,
  height INT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE custom_award_templates ADD COLUMN IF NOT EXISTS image_status TEXT NOT NULL DEFAULT 'none';
ALTER TABLE custom_award_templates ADD COLUMN IF NOT EXISTS image_request_id UUID;
ALTER TABLE custom_award_templates ADD COLUMN IF NOT EXISTS image_sha256 TEXT;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'custom_award_templates_image_status_check'
      AND conrelid = 'custom_award_templates'::regclass
  ) THEN
    ALTER TABLE custom_award_templates
      ADD CONSTRAINT custom_award_templates_image_status_check
      CHECK (image_status IN ('none', 'pending', 'ready', 'failed'));
  END IF;
END$$;
`;

export const INSERT_AWARD_IMAGE_REQUEST_SQL = `
WITH ins AS (
  INSERT INTO friend_award_image_requests (realm, request_id, template_id, award_ref, title, description)
  VALUES ($1, $2::uuid, $3::bigint, $4, $5, $6)
  ON CONFLICT DO NOTHING
  RETURNING request_id
)
UPDATE custom_award_templates t
SET image_status = 'pending', image_request_id = ins.request_id
FROM ins
WHERE t.id = $3::bigint
RETURNING t.id`;

export const CLAIM_AWARD_IMAGE_JOB_SQL = `
UPDATE friend_award_image_requests r
SET lease_token = $2::uuid,
    lease_until = now() + ($3::int * interval '1 millisecond'),
    updated_at = now()
WHERE r.id = (
  SELECT q.id FROM friend_award_image_requests q
  WHERE q.realm = $1
    AND q.local_status NOT IN ('completed', 'failed')
    AND q.next_attempt_at <= now()
    AND (q.lease_until IS NULL OR q.lease_until < now())
    AND ($4::boolean OR q.local_status <> 'waiting')
  ORDER BY q.next_attempt_at, q.id
  FOR UPDATE SKIP LOCKED
  LIMIT 1
)
RETURNING r.*`;

export const UPDATE_AWARD_IMAGE_JOB_SQL = `
WITH upd AS (
  UPDATE friend_award_image_requests
  SET local_status = $3::text,
      remote_status = COALESCE($4::text, remote_status),
      next_attempt_at = now() + ($5::bigint * interval '1 millisecond'),
      submit_attempts = $6::int,
      poll_attempts = $7::int,
      download_attempts = $8::int,
      ack_attempts = $9::int,
      protocol_failures = $10::int,
      last_error_code = CASE $11::text WHEN 'set' THEN $12::text WHEN 'clear' THEN NULL ELSE last_error_code END,
      last_error = CASE $11::text WHEN 'set' THEN $13::text WHEN 'clear' THEN NULL ELSE last_error END,
      last_error_at = CASE $11::text WHEN 'set' THEN now() WHEN 'clear' THEN NULL ELSE last_error_at END,
      submitted_at = CASE WHEN $3::text IN ('submitted', 'remote_queued', 'remote_running', 'downloading')
                          THEN COALESCE(submitted_at, now()) ELSE submitted_at END,
      acknowledged_at = CASE WHEN $14::boolean THEN COALESCE(acknowledged_at, now()) ELSE acknowledged_at END,
      completed_at = CASE WHEN $3::text = 'completed' THEN COALESCE(completed_at, now()) ELSE completed_at END,
      lease_token = NULL,
      lease_until = NULL,
      updated_at = now()
  WHERE id = $1 AND lease_token = $2::uuid
  RETURNING request_id, local_status, stored_at
),
tpl AS (
  UPDATE custom_award_templates t
  SET image_status = 'failed'
  FROM upd
  WHERE t.image_request_id = upd.request_id
    AND upd.local_status = 'failed' AND upd.stored_at IS NULL
    AND t.image_status = 'pending'
  RETURNING t.id
)
SELECT (SELECT count(*) FROM upd)::int AS updated, (SELECT count(*) FROM tpl)::int AS templates_failed`;

export const MARK_AWARD_IMAGE_STORED_SQL = `
UPDATE friend_award_image_requests
SET local_status = 'stored',
    image_sha256 = $3, image_width = $4, image_height = $5, image_bytes = $6,
    stored_at = now(), next_attempt_at = now(),
    protocol_failures = 0, download_attempts = $7::int,
    last_error_code = NULL, last_error = NULL, last_error_at = NULL,
    lease_token = NULL, lease_until = NULL, updated_at = now()
WHERE id = $1 AND lease_token = $2::uuid
RETURNING request_id, template_id`;

export const INSERT_AWARD_IMAGE_SQL = `
INSERT INTO friend_award_images (request_id, png, sha256, width, height)
VALUES ($1::uuid, $2, $3, $4, $5)
ON CONFLICT (request_id) DO NOTHING`;

export const SET_TEMPLATE_IMAGE_READY_SQL = `
UPDATE custom_award_templates
SET image_status = 'ready', image_sha256 = $2
WHERE image_request_id = $1::uuid`;

export const NEXT_AWARD_IMAGE_DUE_SQL = `
SELECT extract(epoch from min(GREATEST(next_attempt_at, COALESCE(lease_until, next_attempt_at)))) * 1000 AS due_ms,
       extract(epoch from now()) * 1000 AS now_ms
FROM friend_award_image_requests
WHERE realm = $1 AND local_status NOT IN ('completed', 'failed')
  AND ($2::boolean OR local_status <> 'waiting')`;

export const AWARD_IMAGE_STATUS_COUNTS_SQL = `
SELECT local_status, count(*)::int AS n
FROM friend_award_image_requests
WHERE realm = $1
GROUP BY local_status`;

export const AWARD_IMAGE_RECENT_ERRORS_SQL = `
SELECT request_id, template_id, local_status, last_error_code, last_error,
       extract(epoch from last_error_at) * 1000 AS last_error_ms
FROM friend_award_image_requests
WHERE realm = $1 AND last_error_at IS NOT NULL
ORDER BY last_error_at DESC
LIMIT $2`;

export const GET_TEMPLATE_IMAGE_SQL = `
SELECT i.png, i.sha256
FROM custom_award_templates t
JOIN friend_award_images i ON i.request_id = t.image_request_id
WHERE t.id = $1 AND t.realm = $2 AND t.image_status = 'ready'`;

export const GET_TEMPLATE_IMAGE_REF_SQL = `
SELECT id, image_status, image_sha256 FROM custom_award_templates WHERE id = $1`;

export interface AwardImageJob {
  id: number;
  requestId: string;
  templateId: number | null;
  awardRef: string;
  title: string;
  description: string;
  localStatus: AwardImageLocalStatus;
  remoteStatus: string | null;
  submitAttempts: number;
  pollAttempts: number;
  downloadAttempts: number;
  ackAttempts: number;
  protocolFailures: number;
  leaseToken: string;
  imageSha256: string | null;
}

export interface AwardImageJobPatch {
  localStatus: AwardImageLocalStatus;
  remoteStatus?: string | null;
  delayMs: number;
  submitAttempts?: number;
  pollAttempts?: number;
  downloadAttempts?: number;
  ackAttempts?: number;
  protocolFailures?: number;
  /** 'keep' leaves the last error as is; an object records a new one. */
  error?: 'keep' | 'clear' | { code: string; message: string };
  acknowledged?: boolean;
}

export interface StoredAwardImage {
  png: Buffer;
  sha256: string;
  width: number;
  height: number;
}

export interface AwardImageRecentError {
  requestId: string;
  templateId: number | null;
  localStatus: string;
  code: string | null;
  message: string | null;
  at: number;
}

export interface AwardImageQueueStore {
  claimDue(leaseMs: number, includeWaiting: boolean): Promise<AwardImageJob | null>;
  /** False when the lease was lost (another worker owns the row now). */
  update(job: AwardImageJob, patch: AwardImageJobPatch): Promise<{ updated: boolean; templateFailed: boolean }>;
  /** One transaction: image bytes, the request's stored state, and the award's reference. */
  storeImage(job: AwardImageJob, image: StoredAwardImage, downloadAttempts: number): Promise<boolean>;
  /** Milliseconds until the next row is due (0 when one is due now), or null when idle. */
  msUntilNextDue(includeWaiting: boolean): Promise<number | null>;
  statusCounts(): Promise<Record<AwardImageLocalStatus, number>>;
  recentErrors(limit: number): Promise<AwardImageRecentError[]>;
}

export async function inTransaction<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

const LEASE_LOST = new Error('award image lease lost');

export function newAwardImageRequestId(): string {
  return randomUUID();
}

export function awardImageAwardRef(realm: string, templateId: number): string {
  return `woc:${realm}:template:${templateId}`.slice(0, 128);
}

/** Queue the one image request for a freshly created template (call inside its transaction). */
export async function enqueueAwardImageRequest(
  client: Pick<PoolClient, 'query'>,
  input: { realm: string; templateId: number; requestId: string; title: string; description: string },
): Promise<boolean> {
  const { rows } = await client.query(INSERT_AWARD_IMAGE_REQUEST_SQL, [
    input.realm,
    input.requestId,
    input.templateId,
    awardImageAwardRef(input.realm, input.templateId),
    input.title,
    input.description,
  ]);
  return rows.length > 0;
}

function int(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

function jobFromRow(r: Record<string, unknown>): AwardImageJob {
  const status = String(r.local_status) as AwardImageLocalStatus;
  return {
    id: int(r.id),
    requestId: String(r.request_id).toLowerCase(),
    templateId: r.template_id === null || r.template_id === undefined ? null : int(r.template_id),
    awardRef: String(r.award_ref),
    title: String(r.title),
    description: String(r.description),
    localStatus: (AWARD_IMAGE_LOCAL_STATUSES as readonly string[]).includes(status) ? status : 'waiting',
    remoteStatus: typeof r.remote_status === 'string' ? r.remote_status : null,
    submitAttempts: int(r.submit_attempts),
    pollAttempts: int(r.poll_attempts),
    downloadAttempts: int(r.download_attempts),
    ackAttempts: int(r.ack_attempts),
    protocolFailures: int(r.protocol_failures),
    leaseToken: String(r.lease_token),
    imageSha256: typeof r.image_sha256 === 'string' ? r.image_sha256 : null,
  };
}

export function awardImageQueueStore(getPool: () => Pool, realm: string): AwardImageQueueStore {
  return {
    async claimDue(leaseMs, includeWaiting) {
      const { rows } = await getPool().query(CLAIM_AWARD_IMAGE_JOB_SQL, [
        realm,
        randomUUID(),
        Math.max(1000, Math.floor(leaseMs)),
        includeWaiting,
      ]);
      return rows[0] ? jobFromRow(rows[0]) : null;
    },
    async update(job, patch) {
      const err = patch.error ?? 'keep';
      const mode = typeof err === 'string' ? err : 'set';
      const { rows } = await getPool().query(UPDATE_AWARD_IMAGE_JOB_SQL, [
        job.id,
        job.leaseToken,
        patch.localStatus,
        patch.remoteStatus ?? null,
        Math.max(0, Math.floor(patch.delayMs)),
        patch.submitAttempts ?? job.submitAttempts,
        patch.pollAttempts ?? job.pollAttempts,
        patch.downloadAttempts ?? job.downloadAttempts,
        patch.ackAttempts ?? job.ackAttempts,
        patch.protocolFailures ?? job.protocolFailures,
        mode,
        typeof err === 'object' ? err.code.slice(0, 64) : null,
        typeof err === 'object' ? err.message.slice(0, 500) : null,
        patch.acknowledged === true,
      ]);
      return {
        updated: int(rows[0]?.updated) > 0,
        templateFailed: int(rows[0]?.templates_failed) > 0,
      };
    },
    async storeImage(job, image, downloadAttempts) {
      try {
        return await inTransaction(getPool(), async (client) => {
          const marked = await client.query(MARK_AWARD_IMAGE_STORED_SQL, [
            job.id,
            job.leaseToken,
            image.sha256,
            image.width,
            image.height,
            image.png.length,
            downloadAttempts,
          ]);
          if (!marked.rows[0]) throw LEASE_LOST;
          await client.query(INSERT_AWARD_IMAGE_SQL, [
            job.requestId,
            image.png,
            image.sha256,
            image.width,
            image.height,
          ]);
          await client.query(SET_TEMPLATE_IMAGE_READY_SQL, [job.requestId, image.sha256]);
          return true;
        });
      } catch (err) {
        if (err === LEASE_LOST) return false;
        throw err;
      }
    },
    async msUntilNextDue(includeWaiting) {
      const { rows } = await getPool().query(NEXT_AWARD_IMAGE_DUE_SQL, [realm, includeWaiting]);
      const due = rows[0]?.due_ms;
      if (due === null || due === undefined) return null;
      return Math.max(0, Number(due) - Number(rows[0].now_ms));
    },
    async statusCounts() {
      const out = Object.fromEntries(AWARD_IMAGE_LOCAL_STATUSES.map((s) => [s, 0])) as Record<
        AwardImageLocalStatus,
        number
      >;
      const { rows } = await getPool().query(AWARD_IMAGE_STATUS_COUNTS_SQL, [realm]);
      for (const r of rows) {
        const s = String(r.local_status) as AwardImageLocalStatus;
        if (s in out) out[s] = int(r.n);
      }
      return out;
    },
    async recentErrors(limit) {
      const { rows } = await getPool().query(AWARD_IMAGE_RECENT_ERRORS_SQL, [
        realm,
        Math.max(1, Math.min(limit, 50)),
      ]);
      return rows.map((r) => ({
        requestId: String(r.request_id),
        templateId: r.template_id === null ? null : int(r.template_id),
        localStatus: String(r.local_status),
        code: typeof r.last_error_code === 'string' ? r.last_error_code : null,
        message: typeof r.last_error === 'string' ? r.last_error : null,
        at: int(r.last_error_ms),
      }));
    },
  };
}

/** The stored PNG for a template's ready image, or null. */
export async function getTemplateAwardImage(
  pool: Pool,
  realm: string,
  templateId: number,
): Promise<{ png: Buffer; sha256: string } | null> {
  const { rows } = await pool.query(GET_TEMPLATE_IMAGE_SQL, [templateId, realm]);
  const row = rows[0];
  if (!row?.png || typeof row.sha256 !== 'string') return null;
  return { png: row.png as Buffer, sha256: row.sha256 };
}

/** A template's image status and checksum (for the issue reveal), or null. */
export async function getTemplateAwardImageRef(
  pool: Pool,
  templateId: number,
): Promise<{ templateId: number; status: string; sha256: string | null } | null> {
  const { rows } = await pool.query(GET_TEMPLATE_IMAGE_REF_SQL, [templateId]);
  const row = rows[0];
  if (!row) return null;
  return {
    templateId: int(row.id),
    status: String(row.image_status),
    sha256: typeof row.image_sha256 === 'string' ? row.image_sha256 : null,
  };
}
