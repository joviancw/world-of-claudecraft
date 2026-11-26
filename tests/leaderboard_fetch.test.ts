import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyBoardPage, fetchBoardBody, pagedFields } from '../src/net/leaderboard_fetch';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('leaderboard_fetch', () => {
  it('emptyBoardPage is a single empty page at the requested size', () => {
    expect(emptyBoardPage(25)).toEqual({
      leaders: [],
      page: 0,
      pageCount: 1,
      total: 0,
      pageSize: 25,
    });
  });

  it('fetchBoardBody sends no auth header without a token and the bearer with one', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ page: 2 }) }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchBoardBody('/api/a')).toEqual({ page: 2 });
    expect(fetchMock).toHaveBeenLastCalledWith('/api/a');
    await fetchBoardBody('/api/b', 'tok');
    expect(fetchMock).toHaveBeenLastCalledWith('/api/b', {
      headers: { Authorization: 'Bearer tok' },
    });
  });

  it('fetchBoardBody resolves null on a non-2xx or a thrown fetch', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, json: async () => ({}) })),
    );
    expect(await fetchBoardBody('/api/a')).toBeNull();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      }),
    );
    expect(await fetchBoardBody('/api/a')).toBeNull();
  });

  it('pagedFields falls back to the request page and the row count', () => {
    expect(pagedFields({}, 3, 10)).toEqual({
      leaders: [],
      page: 3,
      pageCount: 1,
      total: 0,
      pageSize: 10,
    });
    const rows = [1, 2] as never[];
    expect(pagedFields({ leaders: rows, page: 1, pageCount: 4, pageSize: 5 }, 0, 10)).toEqual({
      leaders: rows,
      page: 1,
      pageCount: 4,
      total: 2,
      pageSize: 5,
    });
  });
});
