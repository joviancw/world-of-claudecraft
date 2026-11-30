// POST /api/custom-awards/issue body: one recipient string or a recipients array.

export function parseIssueRecipientLabels(body: Record<string, unknown>): string[] {
  if (Array.isArray(body.recipients)) {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of body.recipients) {
      if (typeof raw !== 'string') continue;
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(trimmed);
    }
    return out;
  }
  const single = typeof body.recipient === 'string' ? body.recipient.trim() : '';
  return single ? [single] : [];
}
