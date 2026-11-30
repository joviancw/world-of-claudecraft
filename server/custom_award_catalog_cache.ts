// Cached read of the public custom-award template catalog (viewer-identical).

import { type CachedRead, createCachedRead } from './cached_read';
import type { CustomAwardCatalogRow, CustomAwardTemplatesStore } from './custom_award_templates_db';
import { friendAwardAlertSoundUrlFromStorageKey } from './custom_award_wire';

const CATALOG_TTL_MS = 30_000;

type CatalogKey = `${number}:${number}`;

const byKey = new Map<CatalogKey, CachedRead<CustomAwardCatalogRow[]>>();

function cacheFor(
  store: CustomAwardTemplatesStore,
  limit: number,
  offset: number,
): CachedRead<CustomAwardCatalogRow[]> {
  const key = `${limit}:${offset}` as CatalogKey;
  let cached = byKey.get(key);
  if (!cached) {
    cached = createCachedRead(() => store.listCatalog(limit, offset), {
      ttlMs: CATALOG_TTL_MS,
      now: () => Date.now(),
    });
    byKey.set(key, cached);
  }
  return cached;
}

export async function readCustomAwardCatalog(
  store: CustomAwardTemplatesStore,
  limit: number,
  offset: number,
): Promise<CustomAwardCatalogRow[]> {
  const lim = Math.max(1, Math.min(limit, 200));
  const off = Math.max(0, offset);
  return cacheFor(store, lim, off).read();
}

export function bustCustomAwardCatalog(): void {
  for (const cached of byKey.values()) cached.bust();
  byKey.clear();
}

export function catalogRowJson(row: CustomAwardCatalogRow): Record<string, unknown> {
  const exhausted = row.maxGrants !== null && row.maxGrants > 0 && row.grantsUsed >= row.maxGrants;
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    authorName: row.authorName,
    maxGrants: row.maxGrants,
    grantsUsed: row.grantsUsed,
    exhausted,
    recipients: row.recipients,
    createdAt: row.createdAt,
    alertSoundStatus: row.alertSoundStatus,
    ...((): Record<string, string> => {
      const alertSoundUrl = friendAwardAlertSoundUrlFromStorageKey(row.alertSoundStorageKey);
      return alertSoundUrl ? { alertSoundUrl } : {};
    })(),
    ...row.image,
  };
}
