import { offensiveName, validUsernameShape } from './auth';
import { effectiveAccountAlias, normalizeAccountAliasInput } from '../src/sim/account_public_label';

export type AccountAliasValidationError =
  | 'invalid'
  | 'not_allowed'
  | 'taken';

export function validateAccountAliasCandidate(raw: string): AccountAliasValidationError | null {
  const normalized = normalizeAccountAliasInput(raw);
  if (!normalized) return null;
  if (!validUsernameShape(normalized)) return 'invalid';
  if (offensiveName(normalized)) return 'not_allowed';
  return null;
}

export function accountAliasWire(
  username: string,
  alias: string | null | undefined,
): { alias: string | null; displayAlias: string } {
  const normalized = normalizeAccountAliasInput(alias ?? '');
  const stored = normalized || null;
  return {
    alias: stored,
    displayAlias: effectiveAccountAlias(username, stored),
  };
}