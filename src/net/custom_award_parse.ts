/** Coerce API number fields (JSON numbers or pg string forms). */
export function coerceAwardCount(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, Math.floor(raw));
  if (typeof raw === 'string' && raw.trim() !== '') {
    const n = Number(raw);
    if (Number.isFinite(n)) return Math.max(0, Math.floor(n));
  }
  return 0;
}

export function coerceMaxGrants(raw: unknown): number | null {
  const n = coerceAwardCount(raw);
  return n > 0 ? n : null;
}