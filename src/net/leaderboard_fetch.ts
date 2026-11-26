// Shared REST plumbing for the paged leaderboard reads (ClientWorld's player,
// developer, patch, renown and daily-reward boards). Every board answers the
// same JSON envelope and degrades the same way: any failure (offline, non-2xx,
// non-JSON) resolves to the empty page, never a throw.

/** The paged envelope the /api leaderboard routes answer. `never` lets the
 *  per-board row types flow through without a cast at each call site. */
export interface BoardBody {
  leaders?: never[];
  page?: number;
  pageCount?: number;
  total?: number;
  pageSize?: number;
  day?: string;
  self?: never;
}

export function emptyBoardPage(pageSize: number) {
  return { leaders: [], page: 0, pageCount: 1, total: 0, pageSize };
}

/** GET one board; the bearer rides the read only when given. Null on any failure. */
export async function fetchBoardBody(url: string, token?: string): Promise<BoardBody | null> {
  try {
    const res =
      token === undefined
        ? await fetch(url)
        : await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return null;
    return (await res.json()) as BoardBody;
  } catch {
    return null;
  }
}

/** The page fields every board shares, with the same fallbacks the boards always used. */
export function pagedFields(data: BoardBody, page: number, pageSize: number) {
  return {
    leaders: data.leaders ?? [],
    page: data.page ?? page,
    pageCount: data.pageCount ?? 1,
    total: data.total ?? data.leaders?.length ?? 0,
    pageSize: data.pageSize ?? pageSize,
  };
}
