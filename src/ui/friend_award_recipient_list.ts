// Locale-aware display for one or many Friend Award recipients (issue feedback).

import { formatList } from './i18n';

export function formatFriendAwardRecipientList(names: readonly string[]): string {
  const uniq: string[] = [];
  const seen = new Set<string>();
  for (const raw of names) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    uniq.push(trimmed);
  }
  if (uniq.length === 0) return '';
  if (uniq.length === 1) return uniq[0];
  return formatList(uniq);
}
