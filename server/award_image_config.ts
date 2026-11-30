import os from 'node:os';
import path from 'node:path';

/**
 * Settings for the optional Windows Award Image service (docs/award-image-integration.md).
 * The API key is read here and handed only to the HTTP client; it never reaches a
 * wire payload, a log line, or the admin status readout.
 */
export interface AwardImageConfig {
  /** True once AWARD_IMAGE_SERVICE_URL is set (and not switched off): new awards queue a request. */
  enabled: boolean;
  /** Why the worker cannot talk to the service yet; requests still queue meanwhile. */
  problem: 'invalid_url' | 'missing_api_key' | null;
  /** Origin only (scheme://host:port), the one host the client will ever connect to. */
  origin: string;
  apiKey: string;
  connectTimeoutMs: number;
  responseTimeoutMs: number;
  downloadTimeoutMs: number;
  healthIntervalMs: number;
  pollIntervalMs: number;
  retryInitialMs: number;
  retryMaxMs: number;
  maxDownloadBytes: number;
  tempDir: string;
}

export const AWARD_IMAGE_DEFAULTS = {
  connectTimeoutMs: 3_000,
  responseTimeoutMs: 10_000,
  downloadTimeoutMs: 60_000,
  healthIntervalMs: 30_000,
  pollIntervalMs: 5_000,
  retryInitialMs: 15_000,
  retryMaxMs: 300_000,
  maxDownloadBytes: 16 * 1024 * 1024,
} as const;

type Env = Record<string, string | undefined>;

function intSetting(env: Env, name: string, fallback: number, min: number, max: number): number {
  const raw = String(env[name] ?? '').trim();
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

/** Origin of a configured service URL, or null when it is not a bare http(s) origin. */
export function awardImageServiceOrigin(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (!url.hostname || url.username || url.password) return null;
  if ((url.pathname !== '' && url.pathname !== '/') || url.search || url.hash) return null;
  return url.origin;
}

export function parseAwardImageConfig(env: Env): AwardImageConfig {
  const rawUrl = String(env.AWARD_IMAGE_SERVICE_URL ?? '').trim();
  const off = String(env.AWARD_IMAGE_ENABLED ?? '').trim() === '0';
  const origin = rawUrl ? awardImageServiceOrigin(rawUrl) : null;
  const apiKey = String(env.AWARD_IMAGE_API_KEY ?? '').trim();
  const d = AWARD_IMAGE_DEFAULTS;
  const retryInitialMs = intSetting(env, 'AWARD_IMAGE_RETRY_INITIAL_MS', d.retryInitialMs, 1_000, 3_600_000);
  return {
    enabled: rawUrl !== '' && !off,
    problem: rawUrl && !origin ? 'invalid_url' : rawUrl && !apiKey ? 'missing_api_key' : null,
    origin: origin ?? '',
    apiKey,
    connectTimeoutMs: intSetting(env, 'AWARD_IMAGE_CONNECT_TIMEOUT_MS', d.connectTimeoutMs, 100, 60_000),
    responseTimeoutMs: intSetting(env, 'AWARD_IMAGE_RESPONSE_TIMEOUT_MS', d.responseTimeoutMs, 500, 120_000),
    downloadTimeoutMs: intSetting(env, 'AWARD_IMAGE_DOWNLOAD_TIMEOUT_MS', d.downloadTimeoutMs, 1_000, 600_000),
    healthIntervalMs: intSetting(env, 'AWARD_IMAGE_HEALTH_INTERVAL_MS', d.healthIntervalMs, 1_000, 3_600_000),
    pollIntervalMs: intSetting(env, 'AWARD_IMAGE_POLL_INTERVAL_MS', d.pollIntervalMs, 250, 600_000),
    retryInitialMs,
    retryMaxMs: Math.max(
      retryInitialMs,
      intSetting(env, 'AWARD_IMAGE_RETRY_MAX_MS', d.retryMaxMs, 1_000, 86_400_000),
    ),
    maxDownloadBytes: intSetting(env, 'AWARD_IMAGE_MAX_DOWNLOAD_BYTES', d.maxDownloadBytes, 1024, 256 * 1024 * 1024),
    tempDir:
      String(env.AWARD_IMAGE_TEMP_DIR ?? '').trim() || path.join(os.tmpdir(), 'woc-award-images'),
  };
}

let cached: AwardImageConfig | null = null;

export function awardImageConfig(): AwardImageConfig {
  cached ??= parseAwardImageConfig(process.env);
  return cached;
}

/** Tests only: re-read process.env on the next awardImageConfig() call. */
export function resetAwardImageConfigCache(): void {
  cached = null;
}
