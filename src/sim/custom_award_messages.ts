// Stable English chat lines for player-awarded achievements (server fan-out and
// client parsers). Host-agnostic: no DOM, no I/O.

export function formatEnglishConjunctionList(items: readonly string[]): string {
  const seen = new Set<string>();
  const uniq: string[] = [];
  for (const raw of items) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    uniq.push(trimmed);
  }
  if (uniq.length === 0) return '';
  if (uniq.length === 1) return uniq[0];
  if (uniq.length === 2) return `${uniq[0]} and ${uniq[1]}`;
  return `${uniq.slice(0, -1).join(', ')}, and ${uniq[uniq.length - 1]}`;
}

export function customAwardSentMessage(title: string, recipient: string): string {
  return `You awarded "${title}" to ${recipient}.`;
}

export function customAwardSentManyMessage(title: string, recipients: readonly string[]): string {
  return customAwardSentMessage(title, formatEnglishConjunctionList(recipients));
}

export function customAwardAnnouncementMessage(
  recipient: string,
  title: string,
  giver: string,
): string {
  return `ACHIEVEMENT UNLOCKED! ${recipient} has earned "${title}"! Awarded by ${giver}.`;
}

export function customAwardAnnouncementManyMessage(
  recipients: readonly string[],
  title: string,
  giver: string,
): string {
  const list = formatEnglishConjunctionList(recipients);
  const verb = recipients.filter((r) => r.trim()).length > 1 ? 'have' : 'has';
  return `ACHIEVEMENT UNLOCKED! ${list} ${verb} earned "${title}"! Awarded by ${giver}.`;
}
