// Opt-in HTTPS for local development on a LAN. Browsers only grant the microphone
// (and other powerful features) on a secure origin, so a phone or laptop on the
// network needs https to record. Off by default; enabled with WOC_DEV_TLS=1, which
// loads the self-signed pair that `npm run dev:cert` writes to .dev-tls/.
//
// Never for production: the production realm terminates TLS at its edge, so this
// refuses to start when NODE_ENV=production.

import * as fs from 'node:fs';
import * as http from 'node:http';
import * as https from 'node:https';
import * as path from 'node:path';

export const DEV_TLS_ENV = 'WOC_DEV_TLS';
export const DEV_TLS_DIR = '.dev-tls';
export const DEV_TLS_CERT_FILE = 'cert.pem';
export const DEV_TLS_KEY_FILE = 'key.pem';

export function devTlsRequested(env: NodeJS.ProcessEnv): boolean {
  return String(env[DEV_TLS_ENV] ?? '').trim() === '1';
}

export function devTlsScheme(env: NodeJS.ProcessEnv): 'http' | 'https' {
  return devTlsRequested(env) ? 'https' : 'http';
}

export function devTlsPaths(cwd: string): { cert: string; key: string } {
  const dir = path.join(cwd, DEV_TLS_DIR);
  return { cert: path.join(dir, DEV_TLS_CERT_FILE), key: path.join(dir, DEV_TLS_KEY_FILE) };
}

/** The key pair when dev TLS is requested; null when it is off. Throws on misuse. */
export function devTlsCredentials(
  env: NodeJS.ProcessEnv,
  cwd: string = process.cwd(),
): { cert: Buffer; key: Buffer } | null {
  if (!devTlsRequested(env)) return null;
  if (env.NODE_ENV === 'production') {
    throw new Error(
      `${DEV_TLS_ENV}=1 is refused when NODE_ENV=production; terminate TLS at the edge instead.`,
    );
  }
  const paths = devTlsPaths(cwd);
  if (!fs.existsSync(paths.cert) || !fs.existsSync(paths.key)) {
    throw new Error(
      `${DEV_TLS_ENV}=1 but ${DEV_TLS_DIR}/ has no certificate. Run "npm run dev:cert" first.`,
    );
  }
  return { cert: fs.readFileSync(paths.cert), key: fs.readFileSync(paths.key) };
}

/** The realm's listener: plain HTTP by default, HTTPS when dev TLS is requested. */
export function createRealmHttpServer(
  handler: http.RequestListener,
  options: { maxHeaderSize: number },
  env: NodeJS.ProcessEnv = process.env,
  cwd: string = process.cwd(),
): http.Server | https.Server {
  const credentials = devTlsCredentials(env, cwd);
  if (!credentials) return http.createServer(options, handler);
  return https.createServer({ ...options, ...credentials }, handler);
}
