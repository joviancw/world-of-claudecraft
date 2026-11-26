/** Stable id for matching earned rows to catalog templates (server uses lower(title)). */
export function friendAwardTitleKey(title: string): string {
  return title.trim().toLowerCase();
}