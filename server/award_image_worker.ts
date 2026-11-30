import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Pool } from 'pg';
import type { ApiResult, AwardImageClient } from './award_image_client';
import { createAwardImageClient } from './award_image_client';
import type { AwardImageConfig } from './award_image_config';
import { awardImageConfig } from './award_image_config';
import {
  backoffDelayMs,
  classifyFailure,
  describeFailure,
  MAX_PROTOCOL_FAILURES,
  pollDelayMs,
} from './award_image_policy';
import { validatePng } from './award_image_png';
import type { AwardImageHealth } from './award_image_protocol';
import { buildCreateJobPayload } from './award_image_protocol';
import {
  type AwardImageJob,
  type AwardImageJobPatch,
  type AwardImageLocalStatus,
  type AwardImageQueueStore,
  type AwardImageRecentError,
  awardImageQueueStore,
} from './award_image_requests_db';

/**
 * In-process worker that drives queued award image requests through the Windows
 * Award Image service: health gate, submit, poll, download + validate + store, then
 * acknowledge. Award creation never waits on any of this; the crest placeholder shows
 * until the template's image reference flips to ready.
 */

export type AwardImageServiceState =
  | 'disabled'
  | 'misconfigured'
  | 'unknown'
  | 'online'
  | 'offline'
  | 'auth_failed';

export interface AwardImageServiceStatus {
  state: AwardImageServiceState;
  origin: string;
  lastCheckedAt: number | null;
  lastOnlineAt: number | null;
  nextCheckAt: number | null;
  consecutiveFailures: number;
  lastError: { code: string; message: string; at: number } | null;
  health: Omit<AwardImageHealth, 'status' | 'apiVersion'> | null;
}

export interface AwardImageAdminStatus {
  service: AwardImageServiceStatus;
  counts: Record<AwardImageLocalStatus, number>;
  recentErrors: AwardImageRecentError[];
}

export interface AwardImageWorkerDeps {
  config: AwardImageConfig;
  store: AwardImageQueueStore;
  client: AwardImageClient | null;
  now?: () => number;
  random?: () => number;
  onImagesChanged?: () => void;
  log?: (line: string) => void;
}

type Failed = Exclude<ApiResult<unknown>, { kind: 'ok' }>;

const IDLE_WAKE_MS = 60_000;
const MIN_WAKE_MS = 250;
const MAX_STEPS_PER_WAKE = 10;
const TEMP_FILE_RE = /^[0-9a-f-]{36}-[0-9a-f]{12}\.part$/;

export class AwardImageWorker {
  private readonly cfg: AwardImageConfig;
  private readonly store: AwardImageQueueStore;
  private readonly client: AwardImageClient | null;
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly onImagesChanged: () => void;
  private readonly log: (line: string) => void;
  private service: AwardImageServiceStatus;
  private nextHealthAt = 0;
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private wakeRequested = false;
  private stopped = true;

  constructor(deps: AwardImageWorkerDeps) {
    this.cfg = deps.config;
    this.store = deps.store;
    this.client = deps.client;
    this.now = deps.now ?? Date.now;
    this.random = deps.random ?? Math.random;
    this.onImagesChanged = deps.onImagesChanged ?? (() => {});
    this.log = deps.log ?? ((line) => console.log(`[award-image] ${line}`));
    this.service = {
      state: !this.cfg.enabled ? 'disabled' : this.cfg.problem ? 'misconfigured' : 'unknown',
      origin: this.cfg.origin,
      lastCheckedAt: null,
      lastOnlineAt: null,
      nextCheckAt: null,
      consecutiveFailures: 0,
      lastError: this.cfg.problem
        ? { code: this.cfg.problem, message: 'award image service is not fully configured', at: this.now() }
        : null,
      health: null,
    };
  }

  status(): AwardImageServiceStatus {
    return { ...this.service, nextCheckAt: this.nextHealthAt || null };
  }

  async adminStatus(): Promise<AwardImageAdminStatus> {
    const [counts, recentErrors] = await Promise.all([
      this.store.statusCounts(),
      this.store.recentErrors(10),
    ]);
    return { service: this.status(), counts, recentErrors };
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    if (!this.cfg.enabled) return;
    void this.cleanTempDir().finally(() => this.schedule(0));
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Wake now (a new request was queued). */
  nudge(): void {
    if (this.stopped || !this.cfg.enabled) return;
    if (this.running) {
      this.wakeRequested = true;
      return;
    }
    this.schedule(0);
  }

  private schedule(ms: number): void {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.wake(), Math.max(0, ms));
    this.timer.unref?.();
  }

  private async wake(): Promise<void> {
    this.timer = null;
    if (this.running || this.stopped) return;
    this.running = true;
    let next = IDLE_WAKE_MS;
    try {
      next = await this.runOnce();
    } catch (err) {
      this.log(`worker pass failed: ${err instanceof Error ? err.message : String(err)}`);
      next = this.cfg.retryInitialMs;
    } finally {
      this.running = false;
    }
    if (this.wakeRequested) {
      this.wakeRequested = false;
      next = 0;
    }
    this.schedule(next);
  }

  /** One worker pass. Returns milliseconds until the next pass should run. */
  async runOnce(): Promise<number> {
    if (!this.cfg.enabled) return IDLE_WAKE_MS;
    if (!this.client || this.cfg.problem) return IDLE_WAKE_MS;
    if (this.service.state !== 'online' || this.now() >= this.nextHealthAt) {
      if (this.service.state !== 'online' && this.now() < this.nextHealthAt) {
        return Math.max(MIN_WAKE_MS, this.nextHealthAt - this.now());
      }
      await this.checkHealth();
      if (this.service.state !== 'online') {
        return Math.max(MIN_WAKE_MS, this.nextHealthAt - this.now());
      }
    }
    const includeWaiting = this.service.health?.acceptingJobs === true;
    let steps = 0;
    while (steps < MAX_STEPS_PER_WAKE) {
      const job = await this.store.claimDue(this.leaseMs(), includeWaiting);
      if (!job) break;
      steps++;
      await this.process(job);
      if (this.service.state !== 'online') {
        return Math.max(MIN_WAKE_MS, this.nextHealthAt - this.now());
      }
    }
    if (steps >= MAX_STEPS_PER_WAKE) return MIN_WAKE_MS;
    const due = await this.store.msUntilNextDue(includeWaiting);
    const untilHealth = Math.max(0, this.nextHealthAt - this.now());
    return Math.min(IDLE_WAKE_MS, Math.max(MIN_WAKE_MS, Math.min(due ?? Infinity, untilHealth)));
  }

  private leaseMs(): number {
    return this.cfg.downloadTimeoutMs + this.cfg.responseTimeoutMs * 3 + 60_000;
  }

  private async checkHealth(): Promise<void> {
    const client = this.client as AwardImageClient;
    const r = await client.health();
    const now = this.now();
    this.service.lastCheckedAt = now;
    if (r.kind === 'ok') {
      if (this.service.state !== 'online') this.log(`service online at ${this.cfg.origin}`);
      this.service.state = 'online';
      this.service.consecutiveFailures = 0;
      this.service.lastOnlineAt = now;
      const { status: _s, apiVersion: _v, ...health } = r.value;
      this.service.health = health;
      this.nextHealthAt = now + this.cfg.healthIntervalMs;
      return;
    }
    this.serviceFailed(r);
  }

  private serviceFailed(r: Failed): void {
    const now = this.now();
    const info = describeFailure(r);
    this.service.lastError = { ...info, at: now };
    this.service.health = null;
    if (classifyFailure(r) === 'auth') {
      if (this.service.state !== 'auth_failed') {
        this.log('the image service rejected the API key; check AWARD_IMAGE_API_KEY');
      }
      this.service.state = 'auth_failed';
      this.nextHealthAt = now + this.cfg.retryMaxMs;
      return;
    }
    if (this.service.state === 'online' || this.service.state === 'unknown') {
      this.log(`service unavailable (${info.code}); requests will wait`);
    }
    this.service.state = 'offline';
    this.service.consecutiveFailures++;
    this.nextHealthAt =
      now +
      backoffDelayMs(
        this.service.consecutiveFailures,
        this.cfg.retryInitialMs,
        this.cfg.retryMaxMs,
        this.random(),
      );
  }

  private async save(job: AwardImageJob, patch: AwardImageJobPatch): Promise<void> {
    const res = await this.store.update(job, patch);
    if (res.templateFailed) this.onImagesChanged();
    if (res.updated && patch.localStatus === 'failed' && typeof patch.error === 'object') {
      this.log(`request ${job.requestId} failed: ${patch.error.code}`);
    }
  }

  /** Common handling for a failed call; returns true when it handled the job. */
  private async handleGenericFailure(
    job: AwardImageJob,
    r: Failed,
    attempts: Partial<AwardImageJobPatch>,
  ): Promise<void> {
    const cls = classifyFailure(r);
    const error = describeFailure(r);
    if (cls === 'offline' || cls === 'auth') {
      this.serviceFailed(r);
      await this.save(job, {
        localStatus: job.localStatus,
        delayMs: Math.max(0, this.nextHealthAt - this.now()),
        error,
        ...attempts,
      });
      return;
    }
    if (cls === 'invalid') {
      await this.save(job, { localStatus: 'failed', delayMs: 0, error, ...attempts });
      return;
    }
    const pf = job.protocolFailures + 1;
    const retryable = cls === 'protocol' || (r.kind === 'http_error' && r.error?.retryable === true);
    const ackStage = job.localStatus === 'stored' || job.localStatus === 'ack_pending';
    if (!retryable && !ackStage) {
      await this.save(job, { localStatus: 'failed', delayMs: 0, error, ...attempts });
      return;
    }
    if (!ackStage && pf >= MAX_PROTOCOL_FAILURES) {
      await this.save(job, { localStatus: 'failed', delayMs: 0, error, protocolFailures: pf, ...attempts });
      return;
    }
    await this.save(job, {
      localStatus: ackStage ? 'ack_pending' : job.localStatus,
      delayMs: backoffDelayMs(pf, this.cfg.retryInitialMs, this.cfg.retryMaxMs, this.random()),
      error,
      protocolFailures: pf,
      ...attempts,
    });
  }

  private async process(job: AwardImageJob): Promise<void> {
    switch (job.localStatus) {
      case 'waiting':
        return this.submit(job);
      case 'submitted':
      case 'remote_queued':
      case 'remote_running':
        return this.poll(job);
      case 'downloading':
        return this.download(job);
      case 'stored':
      case 'ack_pending':
        return this.acknowledge(job);
      default:
        return;
    }
  }

  private async submit(job: AwardImageJob): Promise<void> {
    if (job.templateId === null) {
      await this.save(job, {
        localStatus: 'failed',
        delayMs: 0,
        error: { code: 'award_deleted', message: 'the award was deleted before submission' },
      });
      return;
    }
    const client = this.client as AwardImageClient;
    const submitAttempts = job.submitAttempts + 1;
    const payload = buildCreateJobPayload({
      requestId: job.requestId,
      awardId: job.awardRef,
      title: job.title,
      description: job.description,
    });
    const r = await client.createJob(payload);
    if (r.kind === 'ok') {
      const s = r.value.status;
      if (s === 'failed' || s === 'acknowledged') {
        await this.save(job, {
          localStatus: 'failed',
          remoteStatus: s,
          delayMs: 0,
          submitAttempts,
          protocolFailures: 0,
          error: {
            code: s === 'failed' ? 'remote_failed' : 'remote_acknowledged',
            message: `the image service reports this job as ${s}`,
          },
        });
        return;
      }
      await this.save(job, {
        localStatus: s === 'completed' ? 'downloading' : 'submitted',
        remoteStatus: s,
        delayMs: s === 'completed' ? 0 : this.cfg.pollIntervalMs,
        submitAttempts,
        protocolFailures: 0,
        error: 'clear',
      });
      return;
    }
    if (r.kind === 'http_error' && r.status === 409) {
      await this.save(job, {
        localStatus: 'failed',
        delayMs: 0,
        submitAttempts,
        error: describeFailure(r),
      });
      return;
    }
    await this.handleGenericFailure(job, r, { submitAttempts });
  }

  private async poll(job: AwardImageJob): Promise<void> {
    const client = this.client as AwardImageClient;
    const pollAttempts = job.pollAttempts + 1;
    const r = await client.getJob(job.requestId);
    if (r.kind === 'ok') {
      const v = r.value;
      if (v.status === 'queued' || v.status === 'running') {
        await this.save(job, {
          localStatus: v.status === 'queued' ? 'remote_queued' : 'remote_running',
          remoteStatus: v.status,
          delayMs: pollDelayMs(v.status, this.service.health?.queuedJobs ?? 0, this.cfg.pollIntervalMs),
          pollAttempts,
          protocolFailures: 0,
          error: 'clear',
        });
        return;
      }
      if (v.status === 'completed') {
        await this.save(job, {
          localStatus: 'downloading',
          remoteStatus: v.status,
          delayMs: 0,
          pollAttempts,
          protocolFailures: 0,
          error: 'clear',
        });
        return;
      }
      await this.save(job, {
        localStatus: 'failed',
        remoteStatus: v.status,
        delayMs: 0,
        pollAttempts,
        error:
          v.status === 'failed'
            ? {
                code: v.error?.code ?? 'remote_failed',
                message: v.error?.message ?? 'the image service could not generate this image',
              }
            : { code: 'remote_acknowledged', message: 'acknowledged remotely but never stored here' },
      });
      return;
    }
    if (r.kind === 'http_error' && r.status === 404) {
      await this.save(job, {
        localStatus: 'waiting',
        remoteStatus: null,
        delayMs: 0,
        pollAttempts,
        error: { code: 'job_not_found', message: 'unknown to the image service; resubmitting the same request' },
      });
      return;
    }
    await this.handleGenericFailure(job, r, { pollAttempts });
  }

  private async download(job: AwardImageJob): Promise<void> {
    const client = this.client as AwardImageClient;
    const downloadAttempts = job.downloadAttempts + 1;
    const meta = await client.getJob(job.requestId);
    if (meta.kind !== 'ok') {
      if (meta.kind === 'http_error' && meta.status === 404) {
        await this.save(job, {
          localStatus: 'waiting',
          remoteStatus: null,
          delayMs: 0,
          downloadAttempts,
          error: { code: 'job_not_found', message: 'unknown to the image service; resubmitting the same request' },
        });
        return;
      }
      await this.handleGenericFailure(job, meta, { downloadAttempts });
      return;
    }
    if (meta.value.status !== 'completed' || !meta.value.image) {
      // Back to polling; poll() owns the remote failed / acknowledged outcomes.
      await this.save(job, {
        localStatus: 'submitted',
        remoteStatus: meta.value.status,
        delayMs: 0,
        downloadAttempts,
      });
      return;
    }
    const expected = meta.value.image;
    await fs.promises.mkdir(this.cfg.tempDir, { recursive: true, mode: 0o700 });
    const tmp = path.join(this.cfg.tempDir, `${job.requestId}-${randomBytes(6).toString('hex')}.part`);
    try {
      const r = await client.downloadImage(job.requestId, tmp);
      if (r.kind !== 'ok') {
        if (r.kind === 'http_error' && (r.status === 404 || r.status === 409 || r.status === 410)) {
          const resubmit = r.status === 404;
          const gone = r.status === 410;
          await this.save(job, {
            localStatus: gone ? 'failed' : resubmit ? 'waiting' : 'submitted',
            delayMs: gone || resubmit ? 0 : this.cfg.pollIntervalMs,
            downloadAttempts,
            error: describeFailure(r),
          });
          return;
        }
        await this.handleGenericFailure(job, r, { downloadAttempts });
        return;
      }
      const verdict = await this.verify(tmp, r.value, expected);
      if (!verdict.ok) {
        const pf = job.protocolFailures + 1;
        const permanent = verdict.permanent || pf >= MAX_PROTOCOL_FAILURES;
        await this.save(job, {
          localStatus: permanent ? 'failed' : 'downloading',
          delayMs: permanent ? 0 : backoffDelayMs(pf, this.cfg.retryInitialMs, this.cfg.retryMaxMs, this.random()),
          downloadAttempts,
          protocolFailures: pf,
          error: { code: verdict.code, message: 'downloaded image failed validation' },
        });
        return;
      }
      const stored = await this.store.storeImage(
        job,
        { png: verdict.png, sha256: r.value.sha256, width: verdict.width, height: verdict.height },
        downloadAttempts,
      );
      if (stored) this.onImagesChanged();
    } finally {
      await fs.promises.rm(tmp, { force: true }).catch(() => {});
    }
  }

  private async verify(
    file: string,
    got: { bytes: number; sha256: string },
    expected: { width: number; height: number; sizeBytes: number; sha256: string },
  ): Promise<
    | { ok: true; png: Buffer; width: number; height: number }
    | { ok: false; code: string; permanent: boolean }
  > {
    if (got.bytes !== expected.sizeBytes) return { ok: false, code: 'size_mismatch', permanent: false };
    if (got.sha256 !== expected.sha256) return { ok: false, code: 'checksum_mismatch', permanent: false };
    const png = await fs.promises.readFile(file);
    if (png.length !== got.bytes) return { ok: false, code: 'size_mismatch', permanent: false };
    const check = validatePng(png);
    if (!check.ok) return { ok: false, code: `invalid_png_${check.reason}`, permanent: false };
    if (check.width !== expected.width || check.height !== expected.height) {
      return { ok: false, code: 'dimension_mismatch', permanent: false };
    }
    if (check.height <= check.width) return { ok: false, code: 'not_portrait', permanent: true };
    return { ok: true, png, width: check.width, height: check.height };
  }

  private async acknowledge(job: AwardImageJob): Promise<void> {
    const client = this.client as AwardImageClient;
    const ackAttempts = job.ackAttempts + 1;
    if (!job.imageSha256) {
      await this.save(job, {
        localStatus: 'downloading',
        delayMs: 0,
        ackAttempts,
        error: { code: 'missing_checksum', message: 'no stored checksum; downloading again' },
      });
      return;
    }
    const r = await client.acknowledge(job.requestId, job.imageSha256);
    if (r.kind === 'ok') {
      await this.save(job, {
        localStatus: 'completed',
        delayMs: 0,
        ackAttempts,
        protocolFailures: 0,
        acknowledged: true,
        error: 'clear',
      });
      return;
    }
    if (r.kind === 'http_error' && (r.status === 404 || r.status === 409)) {
      // The image is already stored and shown; the remote copy just cannot be released.
      await this.save(job, {
        localStatus: r.status === 404 ? 'completed' : 'failed',
        delayMs: 0,
        ackAttempts,
        error: describeFailure(r),
      });
      return;
    }
    await this.handleGenericFailure(job, r, { ackAttempts });
  }

  private async cleanTempDir(): Promise<void> {
    try {
      const names = await fs.promises.readdir(this.cfg.tempDir);
      await Promise.all(
        names
          .filter((n) => TEMP_FILE_RE.test(n))
          .map((n) => fs.promises.rm(path.join(this.cfg.tempDir, n), { force: true })),
      );
    } catch {
      // Missing directory: nothing to clean.
    }
  }
}

let singleton: AwardImageWorker | null = null;

/** Start the realm's worker once at boot (no-op when the service is not configured). */
export function startAwardImageWorker(
  getPool: () => Pool,
  realm: string,
  onImagesChanged: () => void,
): AwardImageWorker {
  if (singleton) return singleton;
  const config = awardImageConfig();
  singleton = new AwardImageWorker({
    config,
    store: awardImageQueueStore(getPool, realm),
    client: config.enabled && !config.problem ? createAwardImageClient(config) : null,
    onImagesChanged,
  });
  singleton.start();
  return singleton;
}

export function nudgeAwardImageWorker(): void {
  singleton?.nudge();
}

export function awardImageWorker(): AwardImageWorker | null {
  return singleton;
}
