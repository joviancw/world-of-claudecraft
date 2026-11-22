// Whether GET /api/status advertises a private realm (weekly emissary swap UI).

let advertised = false;

export function setPrivateRealmWeekendAdvert(on: boolean): void {
  advertised = on;
}

export function privateRealmWeekendAdvertised(): boolean {
  return advertised;
}

export async function syncPrivateRealmWeekendFromStatus(
  status: () => Promise<{ private_realm?: boolean }>,
): Promise<void> {
  try {
    const data = await status();
    setPrivateRealmWeekendAdvert(data.private_realm === true);
  } catch {
    setPrivateRealmWeekendAdvert(false);
  }
}