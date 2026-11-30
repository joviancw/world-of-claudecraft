// GET /admin/api/award-images: Award Image service connectivity, queue counts, and
// recent errors for operators. Never includes the API key or any request header.

import type { Pool } from 'pg';
import { requireAdmin } from './admin';
import { awardImageConfig } from './award_image_config';
import { awardImageQueueStore } from './award_image_requests_db';
import { awardImageWorker } from './award_image_worker';
import { ADMIN_META } from './http/middleware/require_admin';
import type { Ctx, RouteDef } from './http/types';
import { json } from './http_util';
import { REALM } from './realm';

async function statusHandler(ctx: Ctx): Promise<void> {
  const worker = awardImageWorker();
  if (worker) {
    json(ctx.res, 200, { enabled: awardImageConfig().enabled, ...(await worker.adminStatus()) });
    return;
  }
  const db = await import('./db');
  const store = awardImageQueueStore(() => db.pool as Pool, REALM);
  const cfg = awardImageConfig();
  const [counts, recentErrors] = await Promise.all([store.statusCounts(), store.recentErrors(10)]);
  json(ctx.res, 200, {
    enabled: cfg.enabled,
    service: {
      state: !cfg.enabled ? 'disabled' : cfg.problem ? 'misconfigured' : 'unknown',
      origin: cfg.origin,
      lastCheckedAt: null,
      lastOnlineAt: null,
      nextCheckAt: null,
      consecutiveFailures: 0,
      lastError: cfg.problem ? { code: cfg.problem, message: '', at: 0 } : null,
      health: null,
    },
    counts,
    recentErrors,
  });
}

export const routes: RouteDef[] = [
  {
    method: 'GET',
    path: '/admin/api/award-images',
    surface: 'admin',
    middleware: [requireAdmin],
    meta: ADMIN_META,
    handler: statusHandler,
  },
];
