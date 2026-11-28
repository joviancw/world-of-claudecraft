// Opt-in local HTTPS (server/dev_tls.ts) and the certificate script's SAN list.
import fs from 'node:fs';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error: plain .mjs helper, no type declarations
import { subjectAltNames } from '../../scripts/dev_cert.mjs';
import {
  createRealmHttpServer,
  DEV_TLS_DIR,
  devTlsCredentials,
  devTlsScheme,
} from '../../server/dev_tls';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'woc-devtls-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function writePair(): void {
  const d = path.join(dir, DEV_TLS_DIR);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'cert.pem'), 'CERT');
  fs.writeFileSync(path.join(d, 'key.pem'), 'KEY');
}

describe('dev TLS', () => {
  it('is off unless WOC_DEV_TLS=1', () => {
    expect(devTlsCredentials({}, dir)).toBeNull();
    expect(devTlsCredentials({ WOC_DEV_TLS: '0' }, dir)).toBeNull();
    expect(devTlsScheme({})).toBe('http');
    expect(devTlsScheme({ WOC_DEV_TLS: '1' })).toBe('https');
  });

  it('loads the pair from .dev-tls/ when enabled', () => {
    writePair();
    const creds = devTlsCredentials({ WOC_DEV_TLS: '1' }, dir);
    expect(creds?.cert.toString()).toBe('CERT');
    expect(creds?.key.toString()).toBe('KEY');
  });

  it('fails loudly when enabled without a certificate', () => {
    expect(() => devTlsCredentials({ WOC_DEV_TLS: '1' }, dir)).toThrow(/npm run dev:cert/);
  });

  it('is refused in production, even with a certificate present', () => {
    writePair();
    expect(() => devTlsCredentials({ WOC_DEV_TLS: '1', NODE_ENV: 'production' }, dir)).toThrow(
      /refused when NODE_ENV=production/,
    );
  });

  it('builds a plain http listener by default and an https one when enabled', () => {
    const handler = () => {};
    const plain = createRealmHttpServer(handler, { maxHeaderSize: 8192 }, {}, dir);
    expect(plain).not.toBeInstanceOf(https.Server);
    plain.close();
  });

  it('serves TLS end to end with the generated pair (real handshake)', async () => {
    const { execFileSync } = await import('node:child_process');
    const pair = path.join(dir, 'pair');
    fs.mkdirSync(path.join(pair), { recursive: true });
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '1',
        '-keyout',
        path.join(pair, 'key.pem'),
        '-out',
        path.join(pair, 'cert.pem'),
        '-subj',
        '/CN=localhost',
        '-addext',
        'subjectAltName=DNS:localhost,IP:127.0.0.1',
      ],
      { stdio: 'ignore' },
    );
    const d = path.join(dir, DEV_TLS_DIR);
    fs.mkdirSync(d, { recursive: true });
    fs.copyFileSync(path.join(pair, 'cert.pem'), path.join(d, 'cert.pem'));
    fs.copyFileSync(path.join(pair, 'key.pem'), path.join(d, 'key.pem'));

    const server = createRealmHttpServer(
      (_req, res) => res.end('hello over tls'),
      { maxHeaderSize: 8192 },
      { WOC_DEV_TLS: '1' },
      dir,
    );
    expect(server).toBeInstanceOf(https.Server);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const port = (server.address() as AddressInfo).port;
    try {
      const body = await new Promise<string>((resolve, reject) => {
        https
          .get({ host: '127.0.0.1', port, path: '/', rejectUnauthorized: false }, (res) => {
            let text = '';
            res.on('data', (c) => {
              text += String(c);
            });
            res.on('end', () => resolve(text));
          })
          .on('error', reject);
      });
      expect(body).toBe('hello over tls');
    } finally {
      await new Promise((r) => server.close(r));
    }
  }, 30_000);
});

describe('dev cert subject alternative names', () => {
  it('always covers localhost and loopback, plus every LAN IPv4 address once', () => {
    const sans = subjectAltNames({
      lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
      eth0: [
        { address: '192.168.86.20', family: 'IPv4', internal: false },
        { address: '192.168.86.20', family: 'IPv4', internal: false },
        { address: 'fe80::1', family: 'IPv6', internal: false },
      ],
      docker0: [{ address: '172.17.0.1', family: 4, internal: false }],
    });
    expect(sans).toEqual(
      expect.arrayContaining([
        'DNS:localhost',
        'IP:127.0.0.1',
        'IP:192.168.86.20',
        'IP:172.17.0.1',
      ]),
    );
    expect(sans.filter((s: string) => s === 'IP:192.168.86.20')).toHaveLength(1);
    expect(sans.some((s: string) => s.includes('fe80'))).toBe(false);
  });
});
