// In-memory AwardImageQueueStore mirroring the SQL semantics of
// server/award_image_requests_db.ts (lease tokens, due ordering, the one request per
// award, the stored-image transaction) on an injectable clock. The real SQL is
// exercised by tests/server/award_image_pg.test.ts against Postgres.
import { randomUUID } from 'node:crypto';
import {
  AWARD_IMAGE_LOCAL_STATUSES,
  type AwardImageJob,
  type AwardImageLocalStatus,
  type AwardImageQueueStore,
  type AwardImageRecentError,
  awardImageAwardRef,
} from '../../../server/award_image_requests_db';

interface Row {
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
  nextAttemptAt: number;
  leaseToken: string | null;
  leaseUntil: number | null;
  lastErrorCode: string | null;
  lastError: string | null;
  lastErrorAt: number | null;
  imageSha256: string | null;
  storedAt: number | null;
  acknowledgedAt: number | null;
}

export interface TemplateImageState {
  status: 'none' | 'pending' | 'ready' | 'failed';
  requestId: string | null;
  sha256: string | null;
}

export class MemoryAwardImageStore implements AwardImageQueueStore {
  readonly rows = new Map<number, Row>();
  readonly templates = new Map<number, TemplateImageState>();
  readonly images = new Map<string, { png: Buffer; sha256: string; width: number; height: number }>();
  private nextId = 1;

  constructor(
    readonly now: () => number,
    readonly realm = 'test',
  ) {}

  /** Template create + request in one step (the transactional create). */
  createTemplate(templateId: number, title: string, description: string, requestId = randomUUID()): boolean {
    this.templates.set(templateId, { status: 'none', requestId: null, sha256: null });
    return this.enqueue(templateId, title, description, requestId);
  }

  enqueue(templateId: number, title: string, description: string, requestId = randomUUID()): boolean {
    for (const r of this.rows.values()) {
      if (r.templateId === templateId || r.requestId === requestId) return false;
    }
    const id = this.nextId++;
    this.rows.set(id, {
      id,
      requestId,
      templateId,
      awardRef: awardImageAwardRef(this.realm, templateId),
      title,
      description,
      localStatus: 'waiting',
      remoteStatus: null,
      submitAttempts: 0,
      pollAttempts: 0,
      downloadAttempts: 0,
      ackAttempts: 0,
      protocolFailures: 0,
      nextAttemptAt: this.now(),
      leaseToken: null,
      leaseUntil: null,
      lastErrorCode: null,
      lastError: null,
      lastErrorAt: null,
      imageSha256: null,
      storedAt: null,
      acknowledgedAt: null,
    });
    const tpl = this.templates.get(templateId) ?? { status: 'none', requestId: null, sha256: null };
    this.templates.set(templateId, { ...tpl, status: 'pending', requestId });
    return true;
  }

  byTemplate(templateId: number): Row | undefined {
    return [...this.rows.values()].find((r) => r.templateId === templateId);
  }

  async claimDue(leaseMs: number, includeWaiting: boolean): Promise<AwardImageJob | null> {
    const now = this.now();
    const due = [...this.rows.values()]
      .filter(
        (r) =>
          r.localStatus !== 'completed' &&
          r.localStatus !== 'failed' &&
          r.nextAttemptAt <= now &&
          (r.leaseUntil === null || r.leaseUntil < now) &&
          (includeWaiting || r.localStatus !== 'waiting'),
      )
      .sort((a, b) => a.nextAttemptAt - b.nextAttemptAt || a.id - b.id);
    const row = due[0];
    if (!row) return null;
    row.leaseToken = randomUUID();
    row.leaseUntil = now + leaseMs;
    return {
      id: row.id,
      requestId: row.requestId,
      templateId: row.templateId,
      awardRef: row.awardRef,
      title: row.title,
      description: row.description,
      localStatus: row.localStatus,
      remoteStatus: row.remoteStatus,
      submitAttempts: row.submitAttempts,
      pollAttempts: row.pollAttempts,
      downloadAttempts: row.downloadAttempts,
      ackAttempts: row.ackAttempts,
      protocolFailures: row.protocolFailures,
      leaseToken: row.leaseToken,
      imageSha256: row.imageSha256,
    };
  }

  async update(
    job: AwardImageJob,
    patch: Parameters<AwardImageQueueStore['update']>[1],
  ): Promise<{ updated: boolean; templateFailed: boolean }> {
    const row = this.rows.get(job.id);
    if (!row || row.leaseToken !== job.leaseToken) return { updated: false, templateFailed: false };
    const now = this.now();
    row.localStatus = patch.localStatus;
    if (patch.remoteStatus) row.remoteStatus = patch.remoteStatus;
    row.nextAttemptAt = now + Math.max(0, patch.delayMs);
    row.submitAttempts = patch.submitAttempts ?? job.submitAttempts;
    row.pollAttempts = patch.pollAttempts ?? job.pollAttempts;
    row.downloadAttempts = patch.downloadAttempts ?? job.downloadAttempts;
    row.ackAttempts = patch.ackAttempts ?? job.ackAttempts;
    row.protocolFailures = patch.protocolFailures ?? job.protocolFailures;
    const err = patch.error ?? 'keep';
    if (err === 'clear') {
      row.lastErrorCode = null;
      row.lastError = null;
      row.lastErrorAt = null;
    } else if (typeof err === 'object') {
      row.lastErrorCode = err.code;
      row.lastError = err.message;
      row.lastErrorAt = now;
    }
    if (patch.acknowledged) row.acknowledgedAt ??= now;
    row.leaseToken = null;
    row.leaseUntil = null;
    let templateFailed = false;
    if (row.localStatus === 'failed' && row.storedAt === null && row.templateId !== null) {
      const tpl = this.templates.get(row.templateId);
      if (tpl && tpl.requestId === row.requestId && tpl.status === 'pending') {
        tpl.status = 'failed';
        templateFailed = true;
      }
    }
    return { updated: true, templateFailed };
  }

  async storeImage(
    job: AwardImageJob,
    image: { png: Buffer; sha256: string; width: number; height: number },
    downloadAttempts: number,
  ): Promise<boolean> {
    const row = this.rows.get(job.id);
    if (!row || row.leaseToken !== job.leaseToken) return false;
    const now = this.now();
    row.localStatus = 'stored';
    row.imageSha256 = image.sha256;
    row.storedAt = now;
    row.nextAttemptAt = now;
    row.protocolFailures = 0;
    row.downloadAttempts = downloadAttempts;
    row.lastErrorCode = null;
    row.lastError = null;
    row.lastErrorAt = null;
    row.leaseToken = null;
    row.leaseUntil = null;
    if (!this.images.has(row.requestId)) this.images.set(row.requestId, { ...image });
    for (const tpl of this.templates.values()) {
      if (tpl.requestId === row.requestId) {
        tpl.status = 'ready';
        tpl.sha256 = image.sha256;
      }
    }
    return true;
  }

  async msUntilNextDue(includeWaiting: boolean): Promise<number | null> {
    const now = this.now();
    let min: number | null = null;
    for (const r of this.rows.values()) {
      if (r.localStatus === 'completed' || r.localStatus === 'failed') continue;
      if (!includeWaiting && r.localStatus === 'waiting') continue;
      const at = Math.max(r.nextAttemptAt, r.leaseUntil ?? r.nextAttemptAt);
      min = min === null ? at : Math.min(min, at);
    }
    return min === null ? null : Math.max(0, min - now);
  }

  async statusCounts(): Promise<Record<AwardImageLocalStatus, number>> {
    const out = Object.fromEntries(AWARD_IMAGE_LOCAL_STATUSES.map((s) => [s, 0])) as Record<
      AwardImageLocalStatus,
      number
    >;
    for (const r of this.rows.values()) out[r.localStatus]++;
    return out;
  }

  async recentErrors(limit: number): Promise<AwardImageRecentError[]> {
    return [...this.rows.values()]
      .filter((r) => r.lastErrorAt !== null)
      .sort((a, b) => (b.lastErrorAt ?? 0) - (a.lastErrorAt ?? 0))
      .slice(0, limit)
      .map((r) => ({
        requestId: r.requestId,
        templateId: r.templateId,
        localStatus: r.localStatus,
        code: r.lastErrorCode,
        message: r.lastError,
        at: r.lastErrorAt ?? 0,
      }));
  }
}
