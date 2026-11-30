// A mock of the Windows Award Image API v1 (openapi.json) for integration tests:
// durable in-memory jobs that survive "offline" periods, Bearer auth, idempotent
// submit, queued -> running -> completed progression on polls, PNG download, and
// acknowledgement, plus fault injection for the failure scenarios.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Socket } from 'node:net';
import { makePng, sha256Hex } from './award_image_png';

export interface MockJob {
  requestId: string;
  payload: { award_id: string; title: string; description: string };
  status: 'queued' | 'running' | 'completed' | 'failed' | 'acknowledged';
  polls: number;
  attempts: number;
  png: Buffer | null;
  sha: string | null;
}

export interface MockBehavior {
  /** Polls before a job reports running, then completed. */
  pollsToRun: number;
  pollsToComplete: number;
  width: number;
  height: number;
  /** Store the next submitted job, then cut the connection before answering. */
  dropNextSubmit: boolean;
  /** Send half of the next image body, then cut the connection. */
  dropNextDownload: boolean;
  /** Serve bytes that are not a decodable PNG (metadata checksum matches them). */
  corruptImage: boolean;
  /** Report a checksum that does not match the served bytes. */
  wrongChecksum: boolean;
  /** Jobs end in failed instead of completed. */
  failJobs: boolean;
  acceptingJobs: boolean;
  /** Extra jobs the health endpoint reports as queued ahead of ours. */
  queuedAhead: number;
  /** Answer every route with 503 (service up, storage unavailable). */
  unavailable: boolean;
  /** Reject every submission as invalid (422). */
  rejectSubmissions: boolean;
}

export interface MockRequestLog {
  method: string;
  path: string;
  auth: string | undefined;
  status: number;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class MockAwardImageService {
  readonly jobs = new Map<string, MockJob>();
  readonly log: MockRequestLog[] = [];
  behavior: MockBehavior = {
    pollsToRun: 1,
    pollsToComplete: 2,
    width: 48,
    height: 64,
    dropNextSubmit: false,
    dropNextDownload: false,
    corruptImage: false,
    wrongChecksum: false,
    failJobs: false,
    acceptingJobs: true,
    queuedAhead: 0,
    unavailable: false,
    rejectSubmissions: false,
  };
  private server: http.Server | null = null;
  private sockets = new Set<Socket>();
  private port = 0;

  constructor(readonly apiKey: string) {}

  get origin(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  async start(): Promise<string> {
    const server = http.createServer((req, res) => void this.handle(req, res));
    server.on('connection', (s) => {
      this.sockets.add(s);
      s.on('close', () => this.sockets.delete(s));
    });
    await new Promise<void>((resolve) => server.listen(this.port, '127.0.0.1', resolve));
    this.port = (server.address() as AddressInfo).port;
    this.server = server;
    return this.origin;
  }

  /** Windows shuts down: connections are refused, but jobs persist. */
  async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    if (!server) return;
    for (const s of this.sockets) s.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  count(method: string, prefix: string): number {
    return this.log.filter((l) => l.method === method && l.path.startsWith(prefix)).length;
  }

  private send(res: http.ServerResponse, req: http.IncomingMessage, status: number, body: unknown): void {
    this.log.push({ method: req.method ?? '', path: req.url ?? '', auth: req.headers.authorization, status });
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  }

  private error(res: http.ServerResponse, req: http.IncomingMessage, status: number, code: string, retryable = false) {
    this.send(res, req, status, { code, message: `${code} (mock)`, retryable });
  }

  private async body(req: http.IncomingMessage): Promise<unknown> {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    try {
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      return undefined;
    }
  }

  private jobJson(job: MockJob) {
    return {
      request_id: job.requestId,
      status: job.status,
      created_at: '2026-11-27T18:04:05.123456Z',
      updated_at: '2026-11-27T18:04:06Z',
      attempts: job.attempts,
      error: job.status === 'failed' ? { code: 'generation_failed', message: 'GPU fault (mock)', retryable: false } : null,
      image:
        job.status === 'completed' && job.png && job.sha
          ? {
              content_type: 'image/png',
              width: this.behavior.width,
              height: this.behavior.height,
              size_bytes: job.png.length,
              sha256: this.behavior.wrongChecksum ? 'f'.repeat(64) : job.sha,
            }
          : null,
    };
  }

  private advance(job: MockJob): void {
    if (job.status !== 'queued' && job.status !== 'running') return;
    job.polls++;
    if (job.polls >= this.behavior.pollsToComplete) {
      if (this.behavior.failJobs) {
        job.status = 'failed';
        return;
      }
      job.attempts = 1;
      job.png = this.behavior.corruptImage
        ? Buffer.concat([makePng(this.behavior.width, this.behavior.height).subarray(0, 40), Buffer.alloc(64, 1)])
        : makePng(this.behavior.width, this.behavior.height, job.requestId.charCodeAt(0));
      job.sha = sha256Hex(job.png);
      job.status = 'completed';
    } else if (job.polls >= this.behavior.pollsToRun) {
      job.status = 'running';
    }
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = req.url ?? '';
    if (req.headers.authorization !== `Bearer ${this.apiKey}`) {
      return this.error(res, req, 401, 'unauthorized');
    }
    if (this.behavior.unavailable) return this.error(res, req, 503, 'storage_unavailable', true);
    if (req.method === 'GET' && url === '/api/v1/health') {
      let queued = this.behavior.queuedAhead;
      let running = 0;
      for (const j of this.jobs.values()) {
        if (j.status === 'queued') queued++;
        if (j.status === 'running') running++;
      }
      return this.send(res, req, 200, {
        status: 'ok',
        api_version: '1',
        generator_ready: true,
        accepting_jobs: this.behavior.acceptingJobs,
        queued_jobs: queued,
        running_jobs: running,
      });
    }
    if (req.method === 'POST' && url === '/api/v1/jobs') {
      const b = (await this.body(req)) as Record<string, unknown> | undefined;
      const keys = b ? Object.keys(b).sort().join(',') : '';
      if (
        this.behavior.rejectSubmissions ||
        !b ||
        keys !== 'award_id,description,request_id,title' ||
        typeof b.request_id !== 'string' ||
        !UUID_RE.test(b.request_id) ||
        typeof b.title !== 'string' ||
        b.title.length < 1 ||
        b.title.length > 200 ||
        typeof b.description !== 'string' ||
        b.description.length < 1 ||
        b.description.length > 1000 ||
        typeof b.award_id !== 'string' ||
        b.award_id.length < 1 ||
        b.award_id.length > 128
      ) {
        return this.error(res, req, 422, 'validation_error');
      }
      const id = b.request_id.toLowerCase();
      const payload = { award_id: b.award_id, title: b.title, description: b.description };
      const existing = this.jobs.get(id);
      if (existing) {
        if (JSON.stringify(existing.payload) !== JSON.stringify(payload)) {
          return this.error(res, req, 409, 'request_id_conflict');
        }
        return this.send(res, req, 200, { request_id: id, status: existing.status });
      }
      this.jobs.set(id, { requestId: id, payload, status: 'queued', polls: 0, attempts: 0, png: null, sha: null });
      if (this.behavior.dropNextSubmit) {
        this.behavior.dropNextSubmit = false;
        this.log.push({ method: 'POST', path: url, auth: req.headers.authorization, status: 0 });
        req.socket.destroy();
        return;
      }
      return this.send(res, req, 202, { request_id: id, status: 'queued' });
    }
    const m = /^\/api\/v1\/jobs\/([^/]+)(\/image|\/acknowledge)?$/.exec(url);
    if (!m) return this.error(res, req, 404, 'not_found');
    const id = decodeURIComponent(m[1]).toLowerCase();
    if (!UUID_RE.test(id)) return this.error(res, req, 422, 'validation_error');
    const job = this.jobs.get(id);
    if (!job) return this.error(res, req, 404, 'job_not_found');
    if (req.method === 'GET' && !m[2]) {
      this.advance(job);
      return this.send(res, req, 200, this.jobJson(job));
    }
    if (req.method === 'GET' && m[2] === '/image') {
      if (job.status === 'acknowledged') return this.error(res, req, 410, 'image_already_acknowledged');
      if (job.status !== 'completed' || !job.png) return this.error(res, req, 409, 'image_not_ready', true);
      this.log.push({ method: 'GET', path: url, auth: req.headers.authorization, status: 200 });
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': String(job.png.length) });
      if (this.behavior.dropNextDownload) {
        this.behavior.dropNextDownload = false;
        res.write(job.png.subarray(0, Math.floor(job.png.length / 2)));
        setTimeout(() => req.socket.destroy(), 10);
        return;
      }
      res.end(job.png);
      return;
    }
    if (req.method === 'POST' && m[2] === '/acknowledge') {
      const b = (await this.body(req)) as Record<string, unknown> | undefined;
      const sha = typeof b?.sha256 === 'string' ? b.sha256.toLowerCase() : '';
      if (!/^[0-9a-f]{64}$/.test(sha)) return this.error(res, req, 422, 'validation_error');
      if (job.status !== 'completed' && job.status !== 'acknowledged') {
        return this.error(res, req, 409, 'invalid_job_state');
      }
      if (sha !== job.sha) return this.error(res, req, 409, 'checksum_mismatch');
      job.status = 'acknowledged';
      job.png = null;
      return this.send(res, req, 200, { request_id: id, status: 'acknowledged' });
    }
    return this.error(res, req, 404, 'not_found');
  }
}
