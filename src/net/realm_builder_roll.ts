// Fetch the realm's monument spotlight roll and hand it to the sim.
//
// The monument in Eastbrook Vale projects the newest name and its inspect card
// lists the rest. Offline that comes from the shipped placeholder in
// src/sim/content/realm_builders.ts; online it comes from the realm's own
// records, through the public read this module calls.
//
// FAIL QUIET, ALWAYS. A realm that has never named anybody, a realm running an
// older server without the endpoint, a request that simply fails: all three
// leave the placeholder showing, which is a plaque waiting for its first name
// rather than a broken one. Nothing here is allowed to keep a player out of the
// world, so the caller does not await it on the critical path.

import {
  type MonumentSpotlightKind,
  type RealmBuilderHonour,
  setMonumentSpotlightKind,
  setRealmBuilderRoll,
} from '../sim/content/realm_builders';

interface RealmBuilderWireEntry {
  year: unknown;
  month: unknown;
  name: unknown;
  awardTitle?: unknown;
  giverName?: unknown;
}

/** Keep only rows shaped the way the sim expects; drop anything else. */
function decode(entries: unknown): RealmBuilderHonour[] {
  if (!Array.isArray(entries)) return [];
  const out: RealmBuilderHonour[] = [];
  for (const raw of entries as RealmBuilderWireEntry[]) {
    const year = Number(raw?.year);
    const month = Number(raw?.month);
    const name = typeof raw?.name === 'string' ? raw.name.trim() : '';
    const awardTitle =
      typeof raw?.awardTitle === 'string' ? raw.awardTitle.trim() : undefined;
    const giverName = typeof raw?.giverName === 'string' ? raw.giverName.trim() : undefined;
    if (!Number.isFinite(year) || !Number.isFinite(month) || name.length === 0) continue;
    if (month < 1 || month > 12) continue;
    out.push({
      year,
      month,
      name,
      ...(awardTitle ? { awardTitle } : {}),
      ...(giverName ? { giverName } : {}),
    });
  }
  return out;
}

function decodeSpotlight(raw: unknown): MonumentSpotlightKind {
  return raw === 'friendAward' ? 'friendAward' : 'realmBuilder';
}

/**
 * Load the roll into the sim, and answer the current plate lines so the
 * caller can re-bake the plaque's projection if the town is already built.
 * Null means nothing changed and the placeholder still stands.
 */
/** True when the sim roll was replaced with server data (non-empty). */
export async function loadRealmBuilderRoll(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { headers: { accept: 'application/json' } });
    if (!res.ok) return false;
    const body = (await res.json()) as { entries?: unknown; spotlight?: unknown };
    setMonumentSpotlightKind(decodeSpotlight(body?.spotlight));
    const entries = decode(body?.entries);
    if (entries.length === 0) {
      setRealmBuilderRoll([]);
      return false;
    }
    setRealmBuilderRoll(entries);
    return true;
  } catch {
    // A realm without the endpoint, or without a network: keep the placeholder.
    return false;
  }
}