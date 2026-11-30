// Award image worker against a mock Windows Award Image service (real HTTP on
// localhost) and an in-memory queue with the SQL store's semantics. Covers the
// integration scenarios in docs/award-image-integration.md "Testing".
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAwardImageClient } from '../../server/award_image_client';
import { type AwardImageConfig, parseAwardImageConfig } from '../../server/award_image_config';
import { MAX_PROTOCOL_FAILURES } from '../../server/award_image_policy';
import { validatePng } from '../../server/award_image_png';
import { AwardImageWorker } from '../../server/award_image_worker';
import { MemoryAwardImageStore } from './helpers/memory_award_image_store';
import { MockAwardImageService } from './helpers/mock_award_image_service';

const KEY = 'mock-award-image-key-0123456789abcdef';

let clock: { t: number };
const now = () => clock.t;
let mock: MockAwardImageService;
let store: MemoryAwardImageStore;
let tempDir: string;
let logs: string[];
let changes: number;

function config(overrides: Record<string, string> = {}): AwardImageConfig {
  return parseAwardImageConfig({
    AWARD_IMAGE_SERVICE_URL: mock.origin,
    AWARD_IMAGE_API_KEY: KEY,
    AWARD_IMAGE_TEMP_DIR: tempDir,
    AWARD_IMAGE_CONNECT_TIMEOUT_MS: '1000',
    AWARD_IMAGE_RESPONSE_TIMEOUT_MS: '3000',
    ...overrides,
  });
}

function worker(cfg = config()): AwardImageWorker {
  return new AwardImageWorker({
    config: cfg,
    store,
    client: createAwardImageClient(cfg),
    now,
    random: () => 0.5,
    onImagesChanged: () => changes++,
    log: (line) => logs.push(line),
  });
}

/** Run passes on the fake clock until `done` holds (or the pass budget runs out). */
async function drive(w: AwardImageWorker, done: () => boolean, maxPasses = 80): Promise<number> {
  let passes = 0;
  while (!done() && passes < maxPasses) {
    const wait = await w.runOnce();
    clock.t += wait;
    passes++;
  }
  return passes;
}

const row = (templateId = 1) => {
  const r = store.byTemplate(templateId);
  if (!r) throw new Error('no request row');
  return r;
};

beforeEach(async () => {
  clock = { t: 1_800_000_000_000 };
  mock = new MockAwardImageService(KEY);
  await mock.start();
  store = new MemoryAwardImageStore(now);
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'award-image-test-'));
  logs = [];
  changes = 0;
});

afterEach(async () => {
  await mock.stop();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('award image worker', () => {
  it('generates, validates, stores and acknowledges while Windows is online', async () => {
    expect(store.createTemplate(1, 'Fish Whisperer', 'Caught every lurkfin.')).toBe(true);
    // Presented immediately with the placeholder: the template is pending, no image yet.
    expect(store.templates.get(1)?.status).toBe('pending');
    const w = worker();
    await drive(w, () => row().localStatus === 'completed');

    const r = row();
    expect(r.localStatus).toBe('completed');
    expect(r.acknowledgedAt).not.toBeNull();
    const tpl = store.templates.get(1);
    expect(tpl?.status).toBe('ready');
    const img = store.images.get(r.requestId);
    expect(img).toBeDefined();
    const check = validatePng(img?.png as Buffer);
    expect(check.ok && check.height > check.width).toBe(true);
    expect(tpl?.sha256).toBe(img?.sha256);
    expect(mock.jobs.get(r.requestId)?.status).toBe('acknowledged');
    expect(mock.jobs.get(r.requestId)?.payload).toEqual({
      award_id: 'woc:test:template:1',
      title: 'Fish Whisperer',
      description: 'Caught every lurkfin.',
    });
    expect(mock.count('POST', '/api/v1/jobs')).toBe(2); // submit + acknowledge
    expect(mock.log.every((l) => l.auth === `Bearer ${KEY}`)).toBe(true);
    expect(changes).toBeGreaterThan(0);
    // The temp download is gone once stored.
    expect(fs.readdirSync(tempDir)).toEqual([]);
  });

  it('queues while Windows is offline and submits automatically once it returns', async () => {
    await mock.stop();
    store.createTemplate(1, 'Night Owl', 'Logged in at 3am.');
    const w = worker();
    const wait = await w.runOnce();
    expect(w.status().state).toBe('offline');
    expect(wait).toBeGreaterThanOrEqual(7_500); // first retry ~15s with jitter
    expect(row().localStatus).toBe('waiting');
    expect(row().submitAttempts).toBe(0);
    expect(store.templates.get(1)?.status).toBe('pending');

    // Still down a while later: backoff grows, nothing is lost.
    clock.t += wait;
    const wait2 = await w.runOnce();
    expect(wait2).toBeGreaterThan(wait);

    await mock.start();
    clock.t += wait2;
    await drive(w, () => row().localStatus === 'completed');
    expect(row().localStatus).toBe('completed');
    expect(mock.jobs.size).toBe(1);
    expect(store.templates.get(1)?.status).toBe('ready');
  });

  it('backs off with bounded jitter while offline instead of flooding', async () => {
    await mock.stop();
    for (let i = 1; i <= 20; i++) store.createTemplate(i, `Award ${i}`, 'x');
    const w = worker();
    const start = clock.t;
    let checks = 0;
    while (clock.t - start < 30 * 60_000) {
      const wait = await w.runOnce();
      checks++;
      expect(wait).toBeLessThanOrEqual(300_000);
      clock.t += wait;
    }
    // ~11s, 22s, 45s, 90s, 180s, then capped near 225s to 300s for half an hour.
    expect(checks).toBeGreaterThanOrEqual(5);
    expect(checks).toBeLessThanOrEqual(15);
    expect([...store.rows.values()].every((r) => r.submitAttempts === 0)).toBe(true);
  });

  it('stretches polling for a long remote queue, then completes', async () => {
    mock.behavior.queuedAhead = 30;
    mock.behavior.pollsToRun = 4;
    mock.behavior.pollsToComplete = 6;
    store.createTemplate(1, 'Patient', 'Waited in line.');
    const w = worker();
    for (let i = 0; i < 20; i++) {
      const wait = await w.runOnce();
      if (row().localStatus === 'remote_queued') break;
      clock.t += wait;
    }
    expect(row().localStatus).toBe('remote_queued');
    // Health saw 30 queued ahead: 5s x ceil(30 / 3), under the 60s cap.
    expect(row().nextAttemptAt - clock.t).toBe(50_000);
    await drive(w, () => row().localStatus === 'completed', 200);
    expect(row().localStatus).toBe('completed');
    expect(row().pollAttempts).toBeGreaterThanOrEqual(5);
  });

  it('recovers the persistent queue after a restart, reusing the same request id', async () => {
    store.createTemplate(1, 'Survivor', 'Outlived a server restart.');
    const a = worker();
    await drive(a, () => row().localStatus === 'submitted');
    const requestId = row().requestId;
    // Restart: worker A is gone; a fresh worker resumes from the stored state.
    const b = worker();
    await drive(b, () => row().localStatus === 'completed');
    expect(row().requestId).toBe(requestId);
    expect(mock.jobs.size).toBe(1);
    expect(mock.count('POST', '/api/v1/jobs')).toBe(2); // one submit, one acknowledge
  });

  it('reclaims a job whose worker died holding the lease once the lease expires', async () => {
    store.createTemplate(1, 'Orphan', 'Its worker crashed mid-step.');
    const crashed = await store.claimDue(60_000, true);
    expect(crashed).not.toBeNull();
    const b = worker();
    const wait = await b.runOnce();
    expect(row().localStatus).toBe('waiting'); // still leased by the dead worker
    clock.t += Math.max(wait, 61_000);
    await drive(b, () => row().localStatus === 'completed');
    expect(row().localStatus).toBe('completed');
  });

  it('never queues two requests for one award, and resubmits a dropped submit idempotently', async () => {
    expect(store.createTemplate(1, 'Once', 'Only once.')).toBe(true);
    expect(store.enqueue(1, 'Once', 'Only once.')).toBe(false);
    expect(store.rows.size).toBe(1);

    mock.behavior.dropNextSubmit = true;
    const w = worker();
    await drive(w, () => row().submitAttempts >= 1);
    expect(row().localStatus).toBe('waiting');
    expect(row().lastErrorCode).toBe('connection_failed');
    expect(w.status().state).toBe('offline');
    await drive(w, () => row().localStatus === 'completed');
    expect(mock.jobs.size).toBe(1);
    expect(row().submitAttempts).toBe(2);
    const submits = mock.log.filter((l) => l.method === 'POST' && l.path === '/api/v1/jobs');
    expect(submits.map((l) => l.status)).toEqual([0, 200]); // dropped, then idempotent duplicate
  });

  it('retries an interrupted download and stores the image', async () => {
    mock.behavior.dropNextDownload = true;
    store.createTemplate(1, 'Flaky Wifi', 'Lost the connection mid-download.');
    const w = worker();
    await drive(w, () => row().lastErrorCode !== null);
    expect(row().localStatus).toBe('downloading');
    expect(row().downloadAttempts).toBe(1);
    expect(store.images.size).toBe(0);
    expect(fs.readdirSync(tempDir)).toEqual([]); // the partial file was removed
    await drive(w, () => row().localStatus === 'completed');
    expect(row().localStatus).toBe('completed');
    expect(store.images.size).toBe(1);
    expect(fs.readdirSync(tempDir)).toEqual([]);
  });

  it('rejects invalid image content and fails the request without acknowledging', async () => {
    mock.behavior.corruptImage = true;
    store.createTemplate(1, 'Glitch', 'Bad bytes.');
    const w = worker();
    await drive(w, () => row().localStatus === 'failed', 200);
    const r = row();
    expect(r.localStatus).toBe('failed');
    expect(r.lastErrorCode).toMatch(/^(invalid_png_|dimension_mismatch)/);
    expect(r.protocolFailures).toBe(MAX_PROTOCOL_FAILURES);
    expect(store.images.size).toBe(0);
    expect(store.templates.get(1)?.status).toBe('failed');
    expect(mock.count('POST', `/api/v1/jobs/${r.requestId}/acknowledge`)).toBe(0);
  });

  it('rejects an image whose checksum does not match the metadata', async () => {
    mock.behavior.wrongChecksum = true;
    store.createTemplate(1, 'Tampered', 'Checksum lies.');
    const w = worker();
    await drive(w, () => row().localStatus === 'failed', 200);
    expect(row().lastErrorCode).toBe('checksum_mismatch');
    expect(store.images.size).toBe(0);
    expect(mock.count('POST', `/api/v1/jobs/${row().requestId}/acknowledge`)).toBe(0);
  });

  it('acknowledges after a restart that happened between storing and acknowledging', async () => {
    store.createTemplate(1, 'Halfway', 'Stored, then the power went out.');
    // Worker A's process dies the instant the image transaction commits.
    const realStore = store.storeImage.bind(store);
    store.storeImage = async (...args) => {
      await realStore(...args);
      throw new Error('simulated crash after commit');
    };
    const a = worker();
    await expect(drive(a, () => row().localStatus === 'stored')).rejects.toThrow('simulated crash');
    store.storeImage = realStore;
    expect(row().localStatus).toBe('stored');
    expect(mock.count('POST', `/api/v1/jobs/${row().requestId}/acknowledge`)).toBe(0);
    expect(store.templates.get(1)?.status).toBe('ready'); // users already see the image
    // Windows is also down when Linux comes back: the ack waits, the image stays.
    await mock.stop();
    const b = worker();
    clock.t += await b.runOnce();
    expect(row().localStatus).toBe('stored');
    await mock.start();
    await drive(b, () => row().localStatus === 'completed');
    expect(row().acknowledgedAt).not.toBeNull();
    expect(mock.jobs.get(row().requestId)?.status).toBe('acknowledged');
  });

  it('pauses on an authentication error, surfaces it, and never logs the key', async () => {
    store.createTemplate(1, 'Locked Out', 'Wrong key.');
    const cfg = config({ AWARD_IMAGE_API_KEY: 'wrong-key-wrong-key-wrong' });
    const w = worker(cfg);
    const wait = await w.runOnce();
    expect(w.status().state).toBe('auth_failed');
    expect(w.status().lastError?.code).toBe('unauthorized');
    expect(wait).toBe(cfg.retryMaxMs);
    expect(mock.count('POST', '/api/v1/jobs')).toBe(0);
    expect(row().localStatus).toBe('waiting');
    const admin = await w.adminStatus();
    expect(JSON.stringify(admin)).not.toContain('wrong-key');
    expect(JSON.stringify(admin)).not.toContain(KEY);
    expect(logs.join('\n')).not.toContain('wrong-key');
  });

  it('fails permanently on a remote generation failure without retrying', async () => {
    mock.behavior.failJobs = true;
    store.createTemplate(1, 'Doomed', 'The GPU gave up.');
    const w = worker();
    await drive(w, () => row().localStatus === 'failed');
    expect(row().lastErrorCode).toBe('generation_failed');
    expect(store.templates.get(1)?.status).toBe('failed');
    expect(changes).toBeGreaterThan(0); // catalog cache busted so the crest stops spinning
    const before = mock.log.length;
    for (let i = 0; i < 5; i++) clock.t += await w.runOnce();
    expect(mock.log.filter((l) => l.path.startsWith('/api/v1/jobs')).length).toBe(
      mock.log.slice(0, before).filter((l) => l.path.startsWith('/api/v1/jobs')).length,
    );
  });

  it('fails on a validation error (422) and on a request id conflict (409)', async () => {
    mock.behavior.rejectSubmissions = true;
    store.createTemplate(1, 'Invalid', 'Rejected by validation.');
    const w = worker();
    await drive(w, () => row(1).localStatus === 'failed');
    expect(row(1).lastErrorCode).toBe('validation_error');
    mock.behavior.rejectSubmissions = false;

    store.createTemplate(2, 'Conflict', 'Same id, other payload.');
    mock.jobs.set(row(2).requestId, {
      requestId: row(2).requestId,
      payload: { award_id: 'other', title: 'other', description: 'other' },
      status: 'queued',
      polls: 0,
      attempts: 0,
      png: null,
      sha: null,
    });
    await drive(w, () => row(2).localStatus === 'failed');
    expect(row(2).lastErrorCode).toBe('request_id_conflict');
  });

  it('keeps serving stored images after Windows shuts down', async () => {
    store.createTemplate(1, 'Keeper', 'Stays forever.');
    const w = worker();
    await drive(w, () => row().localStatus === 'completed');
    await mock.stop();
    for (let i = 0; i < 4; i++) clock.t += await w.runOnce();
    expect(w.status().state).toBe('offline');
    expect(store.templates.get(1)?.status).toBe('ready');
    expect(store.images.get(row().requestId)?.png.length).toBeGreaterThan(0);
  });

  it('resubmits with the same request id when Windows lost the job before anything was stored', async () => {
    store.createTemplate(1, 'Amnesia', 'Windows forgot.');
    const w = worker();
    await drive(w, () => row().localStatus === 'submitted');
    const requestId = row().requestId;
    mock.jobs.clear();
    await drive(w, () => row().localStatus === 'completed');
    expect(row().requestId).toBe(requestId);
    expect(mock.jobs.has(requestId)).toBe(true);
  });

  it('holds new submissions while Windows is not accepting jobs', async () => {
    mock.behavior.acceptingJobs = false;
    store.createTemplate(1, 'Patience', 'Intake paused.');
    const w = worker();
    for (let i = 0; i < 3; i++) clock.t += await w.runOnce();
    expect(row().localStatus).toBe('waiting');
    expect(mock.count('POST', '/api/v1/jobs')).toBe(0);
    mock.behavior.acceptingJobs = true;
    await drive(w, () => row().localStatus === 'completed');
    expect(row().localStatus).toBe('completed');
  });

  it('does nothing when the service is not configured', async () => {
    const cfg = parseAwardImageConfig({});
    const w = new AwardImageWorker({ config: cfg, store, client: null, now });
    expect(cfg.enabled).toBe(false);
    expect(w.status().state).toBe('disabled');
    expect(await w.runOnce()).toBeGreaterThan(0);
    expect(mock.log.length).toBe(0);
  });
});
