import { describe, expect, it } from 'vitest';
import { awardImageServiceOrigin, parseAwardImageConfig } from '../../server/award_image_config';
import {
  backoffDelayMs,
  classifyFailure,
  describeFailure,
  MAX_POLL_DELAY_MS,
  pollDelayMs,
} from '../../server/award_image_policy';
import {
  buildCreateJobPayload,
  parseAcknowledge,
  parseCreateJob,
  parseErrorBody,
  parseHealth,
  parseJobStatus,
} from '../../server/award_image_protocol';

const ID = '7d444840-9dc0-11d1-b245-5ffdce74fad2';
const SHA = 'a'.repeat(64);

describe('award image protocol validators', () => {
  it('parses health and rejects anything off-contract', () => {
    const ok = {
      status: 'ok',
      api_version: '1',
      generator_ready: true,
      accepting_jobs: true,
      queued_jobs: 3,
      running_jobs: 1,
    };
    expect(parseHealth(ok)).toEqual({
      status: 'ok',
      apiVersion: '1',
      generatorReady: true,
      acceptingJobs: true,
      queuedJobs: 3,
      runningJobs: 1,
    });
    expect(parseHealth({ ...ok, api_version: '2' })).toBeNull();
    expect(parseHealth({ ...ok, queued_jobs: -1 })).toBeNull();
    expect(parseHealth({ ...ok, accepting_jobs: 'yes' })).toBeNull();
    expect(parseHealth(null)).toBeNull();
  });

  it('only accepts job bodies naming the request that was sent', () => {
    expect(parseCreateJob({ request_id: ID, status: 'queued' }, ID)).toEqual({ status: 'queued' });
    expect(parseCreateJob({ request_id: ID.toUpperCase(), status: 'queued' }, ID)).toEqual({ status: 'queued' });
    expect(parseCreateJob({ request_id: '00000000-0000-0000-0000-000000000000', status: 'queued' }, ID)).toBeNull();
    expect(parseCreateJob({ request_id: ID, status: 'exploded' }, ID)).toBeNull();
    expect(parseAcknowledge({ request_id: ID, status: 'acknowledged' }, ID)).toBe(true);
    expect(parseAcknowledge({ request_id: ID, status: 'completed' }, ID)).toBe(false);
  });

  it('requires image metadata on completed jobs and validates it strictly', () => {
    const image = { content_type: 'image/png', width: 768, height: 1024, size_bytes: 1000, sha256: SHA };
    const base = { request_id: ID, created_at: 'x', updated_at: 'y', attempts: 1, error: null };
    expect(parseJobStatus({ ...base, status: 'completed', image }, ID)?.image?.sha256).toBe(SHA);
    expect(parseJobStatus({ ...base, status: 'completed', image: null }, ID)).toBeNull();
    expect(parseJobStatus({ ...base, status: 'completed', image: { ...image, content_type: 'text/html' } }, ID)).toBeNull();
    expect(parseJobStatus({ ...base, status: 'completed', image: { ...image, sha256: SHA.toUpperCase() } }, ID)).toBeNull();
    expect(parseJobStatus({ ...base, status: 'completed', image: { ...image, url: 'http://evil' } }, ID)?.image).toEqual({
      contentType: 'image/png',
      width: 768,
      height: 1024,
      sizeBytes: 1000,
      sha256: SHA,
    });
    expect(parseJobStatus({ ...base, status: 'queued', image: null }, ID)?.status).toBe('queued');
    expect(parseJobStatus({ ...base, status: 'failed', error: { code: 'x' }, image: null }, ID)).toBeNull();
  });

  it('parses error bodies and clips their length', () => {
    expect(parseErrorBody({ code: 'c', message: 'm', retryable: false })).toEqual({
      code: 'c',
      message: 'm',
      retryable: false,
    });
    expect(parseErrorBody({ code: 'c', message: 'm' })).toBeNull();
    expect(parseErrorBody({ code: 'c', message: 'm'.repeat(2000), retryable: true })?.message.length).toBe(500);
  });

  it('builds a stable, contract-sized payload', () => {
    const p = buildCreateJobPayload({
      requestId: ID.toUpperCase(),
      awardId: 'woc:eastbrook:template:12',
      title: `  ${'T'.repeat(250)}  `,
      description: '',
    });
    expect(p.request_id).toBe(ID);
    expect(p.title.length).toBe(200);
    expect(p.description).toBe(p.title);
    expect(Object.keys(p).sort()).toEqual(['award_id', 'description', 'request_id', 'title']);
    const again = buildCreateJobPayload({
      requestId: ID.toUpperCase(),
      awardId: 'woc:eastbrook:template:12',
      title: `  ${'T'.repeat(250)}  `,
      description: '',
    });
    expect(again).toEqual(p);
  });
});

describe('award image config', () => {
  it('is disabled until a service URL is set', () => {
    expect(parseAwardImageConfig({}).enabled).toBe(false);
    const c = parseAwardImageConfig({ AWARD_IMAGE_SERVICE_URL: 'http://192.0.2.10:8765', AWARD_IMAGE_API_KEY: 'k' });
    expect(c).toMatchObject({
      enabled: true,
      problem: null,
      origin: 'http://192.0.2.10:8765',
      connectTimeoutMs: 3_000,
      pollIntervalMs: 5_000,
      retryInitialMs: 15_000,
      retryMaxMs: 300_000,
    });
    expect(parseAwardImageConfig({ AWARD_IMAGE_SERVICE_URL: 'http://192.0.2.10:8765', AWARD_IMAGE_ENABLED: '0' }).enabled).toBe(false);
  });

  it('flags a missing key or a URL that is not a bare origin', () => {
    expect(parseAwardImageConfig({ AWARD_IMAGE_SERVICE_URL: 'http://192.0.2.10:8765' }).problem).toBe('missing_api_key');
    for (const bad of ['ftp://h', 'http://u:p@h', 'http://h/api', 'http://h?x=1', 'nonsense']) {
      expect(awardImageServiceOrigin(bad)).toBeNull();
    }
    expect(parseAwardImageConfig({ AWARD_IMAGE_SERVICE_URL: 'http://h/x', AWARD_IMAGE_API_KEY: 'k' }).problem).toBe(
      'invalid_url',
    );
    expect(awardImageServiceOrigin('https://images.example:8765/')).toBe('https://images.example:8765');
  });

  it('clamps numeric settings', () => {
    const c = parseAwardImageConfig({
      AWARD_IMAGE_SERVICE_URL: 'http://h:1',
      AWARD_IMAGE_API_KEY: 'k',
      AWARD_IMAGE_CONNECT_TIMEOUT_MS: '1',
      AWARD_IMAGE_RETRY_INITIAL_MS: '20000',
      AWARD_IMAGE_RETRY_MAX_MS: '5000',
      AWARD_IMAGE_POLL_INTERVAL_MS: 'abc',
    });
    expect(c.connectTimeoutMs).toBe(100);
    expect(c.retryMaxMs).toBe(20_000);
    expect(c.pollIntervalMs).toBe(5_000);
  });
});

describe('award image retry policy', () => {
  it('grows exponentially, caps, and jitters into [50%, 100%]', () => {
    expect(backoffDelayMs(1, 15_000, 300_000, 1)).toBe(15_000);
    expect(backoffDelayMs(2, 15_000, 300_000, 1)).toBe(30_000);
    expect(backoffDelayMs(3, 15_000, 300_000, 0)).toBe(30_000);
    expect(backoffDelayMs(50, 15_000, 300_000, 1)).toBe(300_000);
    for (let i = 0; i < 20; i++) {
      const d = backoffDelayMs(4, 15_000, 300_000, i / 19);
      expect(d).toBeGreaterThanOrEqual(60_000);
      expect(d).toBeLessThanOrEqual(120_000);
    }
  });

  it('polls actively while running and stretches for deep queues', () => {
    expect(pollDelayMs('running', 100, 5_000)).toBe(5_000);
    expect(pollDelayMs('queued', 2, 5_000)).toBe(5_000);
    expect(pollDelayMs('queued', 9, 5_000)).toBe(15_000);
    expect(pollDelayMs('queued', 10_000, 5_000)).toBe(MAX_POLL_DELAY_MS);
  });

  it('classifies failures', () => {
    expect(classifyFailure({ kind: 'network', reason: 'connect_timeout', message: '' })).toBe('offline');
    expect(classifyFailure({ kind: 'http_error', status: 503, error: null })).toBe('offline');
    expect(classifyFailure({ kind: 'http_error', status: 401, error: null })).toBe('auth');
    expect(classifyFailure({ kind: 'http_error', status: 422, error: null })).toBe('invalid');
    expect(classifyFailure({ kind: 'protocol', reason: 'x' })).toBe('protocol');
    expect(classifyFailure({ kind: 'http_error', status: 409, error: null })).toBe('http');
    expect(describeFailure({ kind: 'http_error', status: 418, error: null })).toEqual({
      code: 'http_418',
      message: 'HTTP 418',
    });
  });
});
