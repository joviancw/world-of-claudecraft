// GET /api/custom-award-recipients: other realm characters for the issue picker.

export async function fetchCustomAwardRecipients(base: string, token: string): Promise<string[]> {
  const url = `${base.replace(/\/$/, '')}/api/custom-award-recipients`;
  const res = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { recipients?: { name: string }[] };
  if (!Array.isArray(data.recipients)) return [];
  return data.recipients.map((r) => String(r.name ?? '').trim()).filter(Boolean);
}