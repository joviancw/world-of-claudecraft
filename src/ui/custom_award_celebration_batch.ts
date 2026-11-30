// Collapse multi-recipient UI issues into one giver-side celebration (server still
// writes one activity row per grant).

import type { CustomAwardInboxRow } from '../world_api/deeds';
import { formatFriendAwardRecipientList } from './friend_award_recipient_list';

export const CELEBRATION_BATCH_WINDOW_SEC = 3;
const BATCH_WINDOW_SEC = CELEBRATION_BATCH_WINDOW_SEC;
const GIVER_BATCH_MS = 12_000;

let giverBatchUntil = 0;
let giverBatchKey = '';
let giverBatchGiver = '';

export function armCustomAwardGiverBatchCelebration(title: string, giverName: string): void {
  giverBatchGiver = giverName;
  giverBatchKey = `${title}\0${giverName}`;
  giverBatchUntil = performance.now() + GIVER_BATCH_MS;
}

/** Drop duplicate spectator rows while the giver's batch overlay is active. */
export function skipDuplicateGiverSpectatorCelebration(
  row: CustomAwardInboxRow,
  selfName: string,
): boolean {
  if (performance.now() > giverBatchUntil) return false;
  if (`${row.title}\0${row.giverName}` !== giverBatchKey) return false;
  if (row.giverName !== giverBatchGiver) return false;
  if (selfName && selfName !== giverBatchGiver) return false;
  return true;
}

/** Whether a celebration label names this player (single name or a conjunction list). */
export function celebrationRecipientIncludes(label: string, selfName: string): boolean {
  const self = selfName.trim();
  if (!self) return false;
  const norm = self.toLowerCase();
  const trimmed = label.trim();
  if (!trimmed) return false;
  if (trimmed.toLowerCase() === norm) return true;
  const parts = trimmed
    .split(/\s*,\s*|\s+and\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.some((p) => p.toLowerCase() === norm);
}

export function celebrationBatchKey(row: Pick<CustomAwardInboxRow, 'title' | 'giverName' | 'createdAt'>): string {
  const bucket = Math.floor(row.createdAt / BATCH_WINDOW_SEC);
  return `${row.title}\0${row.giverName}\0${bucket}`;
}

export function collapseCustomAwardCelebrationRows(
  rows: readonly CustomAwardInboxRow[],
): CustomAwardInboxRow[] {
  const buckets = new Map<string, CustomAwardInboxRow[]>();
  for (const row of rows) {
    const bucket = Math.floor(row.createdAt / BATCH_WINDOW_SEC);
    const key = `${row.title}\0${row.giverName}\0${bucket}`;
    const list = buckets.get(key) ?? [];
    list.push(row);
    buckets.set(key, list);
  }
  const out: CustomAwardInboxRow[] = [];
  for (const group of buckets.values()) {
    if (group.length <= 1) {
      out.push(group[0]);
      continue;
    }
    const names = group.map((r) => r.recipientName);
    out.push({
      ...group[0],
      recipientName: formatFriendAwardRecipientList(names),
    });
  }
  out.sort((a, b) => a.id - b.id);
  return out;
}