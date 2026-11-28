// Create the self-signed certificate that WOC_DEV_TLS=1 serves (local development only).
//
//   npm run dev:cert            # writes .dev-tls/cert.pem and .dev-tls/key.pem
//   npm run dev:cert -- --force # replace an existing pair (devices must re-accept it)
//
// The certificate covers localhost and every IPv4 address this machine has, so a
// device on the LAN can open https://<this-machine-ip>:8787. It is not trusted by any
// browser: each device accepts it once. Keep .dev-tls/ out of git (it is gitignored).

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const DIR = path.join(process.cwd(), '.dev-tls');
const CERT = path.join(DIR, 'cert.pem');
const KEY = path.join(DIR, 'key.pem');

/** Subject alternative names: localhost, loopback, and every non-internal IPv4 address. */
export function subjectAltNames(interfaces = os.networkInterfaces()) {
  const names = new Set(['DNS:localhost', 'IP:127.0.0.1']);
  for (const addrs of Object.values(interfaces)) {
    for (const addr of addrs ?? []) {
      const ipv4 = addr.family === 'IPv4' || addr.family === 4;
      if (ipv4 && !addr.internal) names.add(`IP:${addr.address}`);
    }
  }
  return [...names];
}

function main() {
  const force = process.argv.includes('--force');
  if (fs.existsSync(CERT) && fs.existsSync(KEY) && !force) {
    console.log(
      `${path.relative(process.cwd(), DIR)}/ already has a certificate. Pass --force to replace it.`,
    );
    return;
  }
  try {
    execFileSync('openssl', ['version'], { stdio: 'ignore' });
  } catch {
    console.error('openssl is required to create the development certificate.');
    process.exit(1);
  }
  fs.mkdirSync(DIR, { recursive: true });
  const sans = subjectAltNames().join(',');
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-sha256',
      '-days',
      '825',
      '-keyout',
      KEY,
      '-out',
      CERT,
      '-subj',
      '/CN=World of ClaudeCraft (local development)',
      '-addext',
      `subjectAltName=${sans}`,
    ],
    { stdio: 'ignore' },
  );
  fs.chmodSync(KEY, 0o600);
  console.log(
    `Wrote ${path.relative(process.cwd(), CERT)} and ${path.relative(process.cwd(), KEY)}`,
  );
  console.log(`Covers: ${sans.replaceAll('IP:', '').replaceAll('DNS:', '')}`);
  console.log(
    'Start the server with WOC_DEV_TLS=1, then open https://<ip>:8787 and accept the warning once.',
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
