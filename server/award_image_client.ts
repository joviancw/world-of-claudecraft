import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import type { AwardImageConfig } from './award_image_config';
import {
  type AwardImageCreateJob,
  type AwardImageError,
  type AwardImageHealth,
  type AwardImageJobStatus,
  type RemoteJobStatus,
  isRequestUuid,
  parseAcknowledge,
  parseCreateJob,
  parseErrorBody,
  parseHealth,
  parseJobStatus,
} from './award_image_protocol';

/**
 * Award Image API v1 client. Talks only to the configured origin, sends the API key
 * only in the Authorization header, never follows redirects, caps every body it
 * reads, and leaves TLS certificate verification on (Node's default) for https.
 */

const API_PREFIX = '/api/v1';
const MAX_JSON_BYTES = 64 * 1024;

export type NetworkReason = 'connect_timeout' | 'response_timeout' | 'connection_failed';

export type ApiResult<T> =
  | { kind: 'ok'; status: number; value: T }
  | { kind: 'http_error'; status: number; error: AwardImageError | null }
  | { kind: 'network'; reason: NetworkReason; message: string }
  | { kind: 'protocol'; reason: string };

export interface DownloadedImage {
  path: string;
  bytes: number;
  sha256: string;
}

export interface AwardImageClient {
  health(): Promise<ApiResult<AwardImageHealth>>;
  createJob(job: AwardImageCreateJob): Promise<ApiResult<{ status: RemoteJobStatus; created: boolean }>>;
  getJob(requestId: string): Promise<ApiResult<AwardImageJobStatus>>;
  downloadImage(requestId: string, destPath: string): Promise<ApiResult<DownloadedImage>>;
  acknowledge(requestId: string, sha256: string): Promise<ApiResult<true>>;
}

class ClientFailure extends Error {
  constructor(
    readonly reason: NetworkReason | 'too_large',
    message: string,
  ) {
    super(message);
  }
}

interface RawResponse {
  status: number;
  contentType: string;
  body: Buffer;
}

interface SendOptions {
  method: 'GET' | 'POST';
  path: string;
  json?: unknown;
  accept: string;
  timeoutMs: number;
  /** When set, a 200 body streams to this file instead of memory. */
  sinkPath?: string;
  maxBytes: number;
}

type SinkResult = { bytes: number; sha256: string };

function safeMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw.replace(/bearer\s+\S+/gi, 'Bearer [redacted]').slice(0, 300);
}

export function createAwardImageClient(cfg: AwardImageConfig): AwardImageClient {
  const base = new URL(cfg.origin);
  const isHttps = base.protocol === 'https:';
  const transport = isHttps ? https : http;

  function send(opts: SendOptions): Promise<{ raw: RawResponse; sink: SinkResult | null }> {
    const payload = opts.json === undefined ? null : Buffer.from(JSON.stringify(opts.json));
    const headers: Record<string, string> = {
      Authorization: `Bearer ${cfg.apiKey}`,
      Accept: opts.accept,
      'User-Agent': 'woc-award-image/1',
    };
    if (payload) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = String(payload.length);
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      let connectTimer: NodeJS.Timeout | null = null;
      let sinkStream: fs.WriteStream | null = null;
      const finish = (err: Error | null, value?: { raw: RawResponse; sink: SinkResult | null }) => {
        if (settled) return;
        settled = true;
        clearTimeout(overall);
        if (connectTimer) clearTimeout(connectTimer);
        if (err) {
          req.destroy();
          if (sinkStream) {
            const p = opts.sinkPath as string;
            sinkStream.destroy();
            fs.promises.rm(p, { force: true }).catch(() => {});
          }
          reject(err);
        } else resolve(value as { raw: RawResponse; sink: SinkResult | null });
      };
      const req = transport.request({
        protocol: base.protocol,
        hostname: base.hostname,
        port: base.port || (isHttps ? 443 : 80),
        method: opts.method,
        path: `${API_PREFIX}${opts.path}`,
        headers,
        agent: false,
      });
      const overall = setTimeout(
        () => finish(new ClientFailure('response_timeout', 'response timed out')),
        opts.timeoutMs,
      );
      req.on('socket', (socket) => {
        if (!socket.connecting) return;
        connectTimer = setTimeout(
          () => finish(new ClientFailure('connect_timeout', 'connect timed out')),
          cfg.connectTimeoutMs,
        );
        socket.once(isHttps ? 'secureConnect' : 'connect', () => {
          if (connectTimer) clearTimeout(connectTimer);
          connectTimer = null;
        });
      });
      req.on('error', (err) => finish(new ClientFailure('connection_failed', safeMessage(err))));
      req.on('response', (res) => {
        const status = res.statusCode ?? 0;
        const contentType = String(res.headers['content-type'] ?? '').toLowerCase();
        const declared = Number(res.headers['content-length']);
        const streamToSink = status === 200 && opts.sinkPath !== undefined;
        const cap = streamToSink ? opts.maxBytes : MAX_JSON_BYTES;
        if (Number.isFinite(declared) && declared > cap) {
          finish(new ClientFailure('too_large', 'response larger than allowed'));
          return;
        }
        let total = 0;
        const chunks: Buffer[] = [];
        const hash = streamToSink ? createHash('sha256') : null;
        if (streamToSink) {
          sinkStream = fs.createWriteStream(opts.sinkPath as string, { flags: 'wx', mode: 0o600 });
          sinkStream.on('error', (err) =>
            finish(new ClientFailure('connection_failed', safeMessage(err))),
          );
        }
        res.on('data', (chunk: Buffer) => {
          if (settled) return;
          total += chunk.length;
          if (total > cap) {
            finish(new ClientFailure('too_large', 'response larger than allowed'));
            return;
          }
          if (hash && sinkStream) {
            hash.update(chunk);
            sinkStream.write(chunk);
          } else chunks.push(chunk);
        });
        res.on('error', (err) => finish(new ClientFailure('connection_failed', safeMessage(err))));
        res.on('end', () => {
          if (settled) return;
          const raw = { status, contentType, body: Buffer.concat(chunks) };
          if (hash && sinkStream) {
            const digest = hash.digest('hex');
            sinkStream.end(() => finish(null, { raw, sink: { bytes: total, sha256: digest } }));
          } else finish(null, { raw, sink: null });
        });
      });
      if (payload) req.write(payload);
      req.end();
    });
  }

  function failure<T>(err: unknown): ApiResult<T> {
    if (err instanceof ClientFailure) {
      if (err.reason === 'too_large') return { kind: 'protocol', reason: 'response_too_large' };
      return { kind: 'network', reason: err.reason, message: err.message };
    }
    return { kind: 'network', reason: 'connection_failed', message: safeMessage(err) };
  }

  function parseJson(raw: RawResponse): unknown {
    if (!raw.contentType.startsWith('application/json')) return undefined;
    try {
      return JSON.parse(raw.body.toString('utf8'));
    } catch {
      return undefined;
    }
  }

  function nonOk<T>(raw: RawResponse): ApiResult<T> {
    if (raw.status >= 300 && raw.status < 400) return { kind: 'protocol', reason: 'redirect_refused' };
    return { kind: 'http_error', status: raw.status, error: parseErrorBody(parseJson(raw)) };
  }

  async function jsonCall<T>(
    opts: Omit<SendOptions, 'accept' | 'maxBytes' | 'timeoutMs'>,
    okStatuses: readonly number[],
    parse: (body: unknown, status: number) => T | null,
  ): Promise<ApiResult<T>> {
    let raw: RawResponse;
    try {
      ({ raw } = await send({
        ...opts,
        accept: 'application/json',
        maxBytes: MAX_JSON_BYTES,
        timeoutMs: cfg.responseTimeoutMs,
      }));
    } catch (err) {
      return failure(err);
    }
    if (!okStatuses.includes(raw.status)) return nonOk(raw);
    const value = parse(parseJson(raw), raw.status);
    return value === null
      ? { kind: 'protocol', reason: 'invalid_response_body' }
      : { kind: 'ok', status: raw.status, value };
  }

  function jobPath(requestId: string, suffix = ''): string | null {
    if (!isRequestUuid(requestId)) return null;
    return `/jobs/${encodeURIComponent(requestId.toLowerCase())}${suffix}`;
  }

  return {
    health() {
      return jsonCall({ method: 'GET', path: '/health' }, [200], (body) => parseHealth(body));
    },
    createJob(job) {
      if (!isRequestUuid(job.request_id)) {
        return Promise.resolve({ kind: 'protocol', reason: 'invalid_request_id' });
      }
      return jsonCall({ method: 'POST', path: '/jobs', json: job }, [200, 202], (body, status) => {
        const parsed = parseCreateJob(body, job.request_id);
        return parsed ? { status: parsed.status, created: status === 202 } : null;
      });
    },
    getJob(requestId) {
      const p = jobPath(requestId);
      if (!p) return Promise.resolve({ kind: 'protocol', reason: 'invalid_request_id' });
      return jsonCall({ method: 'GET', path: p }, [200], (body) => parseJobStatus(body, requestId));
    },
    async downloadImage(requestId, destPath) {
      const p = jobPath(requestId, '/image');
      if (!p) return { kind: 'protocol', reason: 'invalid_request_id' };
      let out: { raw: RawResponse; sink: SinkResult | null };
      try {
        out = await send({
          method: 'GET',
          path: p,
          accept: 'image/png',
          sinkPath: destPath,
          maxBytes: cfg.maxDownloadBytes,
          timeoutMs: cfg.downloadTimeoutMs,
        });
      } catch (err) {
        return failure(err);
      }
      if (out.raw.status !== 200 || !out.sink) return nonOk(out.raw);
      if (!out.raw.contentType.startsWith('image/png')) {
        await fs.promises.rm(destPath, { force: true });
        return { kind: 'protocol', reason: 'unexpected_content_type' };
      }
      return { kind: 'ok', status: 200, value: { path: destPath, ...out.sink } };
    },
    acknowledge(requestId, sha256) {
      const p = jobPath(requestId, '/acknowledge');
      if (!p) return Promise.resolve({ kind: 'protocol', reason: 'invalid_request_id' });
      return jsonCall({ method: 'POST', path: p, json: { sha256 } }, [200], (body) =>
        parseAcknowledge(body, requestId) ? (true as const) : null,
      );
    },
  };
}
