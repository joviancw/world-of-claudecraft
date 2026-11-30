import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAwardImageClient } from '../../server/award_image_client';
import { parseAwardImageConfig } from '../../server/award_image_config';
import { makePng, sha256Hex } from './helpers/award_image_png';

const KEY = 'client-test-key-abcdefghijklmnop';
const ID = '7d444840-9dc0-11d1-b245-5ffdce74fad2';

type Handler = (req: http.IncomingMessage, res: http.ServerResponse) => void;
const servers: http.Server[] = [];
let dir: string;

async function serve(handler: Handler): Promise<string> {
  const s = http.createServer(handler);
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}

function client(origin: string, extra: Record<string, string> = {}) {
  return createAwardImageClient(
    parseAwardImageConfig({
      AWARD_IMAGE_SERVICE_URL: origin,
      AWARD_IMAGE_API_KEY: KEY,
      AWARD_IMAGE_RESPONSE_TIMEOUT_MS: '600',
      AWARD_IMAGE_DOWNLOAD_TIMEOUT_MS: '1500',
      ...extra,
    }),
  );
}

const json = (res: http.ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'award-image-client-'));
});

afterEach(async () => {
  for (const s of servers.splice(0)) {
    s.closeAllConnections();
    await new Promise<void>((r) => s.close(() => r()));
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('award image client', () => {
  it('sends the key only in the Authorization header, under /api/v1', async () => {
    const seen: http.IncomingMessage[] = [];
    const origin = await serve((req, res) => {
      seen.push(req);
      json(res, 200, {
        status: 'ok',
        api_version: '1',
        generator_ready: true,
        accepting_jobs: true,
        queued_jobs: 0,
        running_jobs: 0,
      });
    });
    const r = await client(origin).health();
    expect(r.kind).toBe('ok');
    expect(seen[0].url).toBe('/api/v1/health');
    expect(seen[0].headers.authorization).toBe(`Bearer ${KEY}`);
    const others = Object.entries(seen[0].headers).filter(([k]) => k !== 'authorization');
    expect(JSON.stringify(others)).not.toContain(KEY);
    expect(seen[0].url).not.toContain(KEY);
  });

  it('does not follow redirects to other hosts', async () => {
    let elsewhere = 0;
    const other = await serve((_req, res) => {
      elsewhere++;
      json(res, 200, {});
    });
    const origin = await serve((_req, res) => {
      res.writeHead(302, { Location: `${other}/api/v1/health` });
      res.end();
    });
    const r = await client(origin).health();
    expect(r).toEqual({ kind: 'protocol', reason: 'redirect_refused' });
    expect(elsewhere).toBe(0);
  });

  it('reports a refused connection and a response timeout as network failures', async () => {
    const dead = await serve(() => {});
    const port = new URL(dead).port;
    const s = servers.pop() as http.Server;
    await new Promise<void>((r) => s.close(() => r()));
    const refused = await client(`http://127.0.0.1:${port}`).health();
    expect(refused).toMatchObject({ kind: 'network', reason: 'connection_failed' });

    const hang = await serve(() => {});
    const t0 = Date.now();
    const timedOut = await client(hang).health();
    expect(timedOut).toMatchObject({ kind: 'network', reason: 'response_timeout' });
    expect(Date.now() - t0).toBeLessThan(3_000);
  });

  it('rejects malformed, oversized, and mismatched bodies', async () => {
    const origin = await serve((req, res) => {
      if (req.url === '/api/v1/health') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html></html>');
      } else if (req.url === `/api/v1/jobs/${ID}`) {
        json(res, 200, { pad: 'x'.repeat(100 * 1024) });
      } else {
        json(res, 202, { request_id: '00000000-0000-0000-0000-000000000000', status: 'queued' });
      }
    });
    const c = client(origin);
    expect(await c.health()).toEqual({ kind: 'protocol', reason: 'invalid_response_body' });
    expect(await c.getJob(ID)).toEqual({ kind: 'protocol', reason: 'response_too_large' });
    const created = await c.createJob({ request_id: ID, award_id: 'a', title: 't', description: 'd' });
    expect(created).toEqual({ kind: 'protocol', reason: 'invalid_response_body' });
    expect(await c.getJob('../../etc/passwd')).toEqual({ kind: 'protocol', reason: 'invalid_request_id' });
  });

  it('distinguishes 202 created from a 200 duplicate and surfaces error bodies', async () => {
    let n = 0;
    const origin = await serve((_req, res) => {
      n++;
      if (n === 1) json(res, 202, { request_id: ID, status: 'queued' });
      else if (n === 2) json(res, 200, { request_id: ID, status: 'running' });
      else json(res, 409, { code: 'request_id_conflict', message: 'different payload', retryable: false });
    });
    const c = client(origin);
    const job = { request_id: ID, award_id: 'a', title: 't', description: 'd' };
    expect(await c.createJob(job)).toMatchObject({ kind: 'ok', value: { status: 'queued', created: true } });
    expect(await c.createJob(job)).toMatchObject({ kind: 'ok', value: { status: 'running', created: false } });
    expect(await c.createJob(job)).toEqual({
      kind: 'http_error',
      status: 409,
      error: { code: 'request_id_conflict', message: 'different payload', retryable: false },
    });
  });

  it('streams a download to disk with its SHA-256', async () => {
    const png = makePng(30, 40);
    const origin = await serve((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': String(png.length) });
      res.end(png);
    });
    const dest = path.join(dir, 'ok.part');
    const r = await client(origin).downloadImage(ID, dest);
    expect(r).toEqual({ kind: 'ok', status: 200, value: { path: dest, bytes: png.length, sha256: sha256Hex(png) } });
    expect(fs.readFileSync(dest).equals(png)).toBe(true);
  });

  it('enforces the size cap and content type, removing partial files', async () => {
    const big = Buffer.alloc(4096, 1);
    const ids = {
      declared: 'aaaaaaaa-0000-4000-8000-000000000001',
      chunked: 'aaaaaaaa-0000-4000-8000-000000000002',
      html: 'aaaaaaaa-0000-4000-8000-000000000003',
    };
    const origin = await serve((req, res) => {
      if (req.url?.includes(ids.declared)) {
        res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': String(big.length) });
        res.end(big);
      } else if (req.url?.includes(ids.html)) {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html></html>');
      } else {
        res.writeHead(200, { 'Content-Type': 'image/png' });
        res.write(big.subarray(0, 1000));
        res.end(big.subarray(1000));
      }
    });
    const c = client(origin, { AWARD_IMAGE_MAX_DOWNLOAD_BYTES: '2048' });
    const run = (label: keyof typeof ids) => c.downloadImage(ids[label], path.join(dir, `${label}.part`));
    expect(await run('declared')).toEqual({ kind: 'protocol', reason: 'response_too_large' });
    expect(await run('chunked')).toEqual({ kind: 'protocol', reason: 'response_too_large' });
    expect(await run('html')).toEqual({ kind: 'protocol', reason: 'unexpected_content_type' });
    await new Promise((r) => setTimeout(r, 50));
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it('never disables TLS certificate verification', () => {
    const src = fs.readFileSync(path.join(__dirname, '../../server/award_image_client.ts'), 'utf8');
    expect(src).not.toMatch(/rejectUnauthorized|NODE_TLS_REJECT_UNAUTHORIZED|checkServerIdentity/);
  });
});
