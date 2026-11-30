/** Public label for an account: custom alias when set, otherwise login name. */
export function effectiveAccountAlias(
  username: string,
  alias: string | null | undefined,
): string {
  const trimmed = alias?.trim() ?? '';
  return trimmed || username;
}

/** Normalize alias input from a form (empty clears a custom alias). */
export function normalizeAccountAliasInput(raw: string): string {
  return raw.trim();
}
