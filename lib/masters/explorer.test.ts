import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/lib/db';
import { FRESH_MS, RateLimited, SignInExpired, TokenMissing, TokenRejected, createExplorer, explorerKey } from '@/lib/masters/explorer';
import { getToken, setToken, clearToken } from '@/lib/masters/token';
import type { ExplorerResult } from '@/lib/types';

const FEN1 = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const FEN2 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1';
const result = (fen: string): ExplorerResult => ({ fen, total: 9, moves: [], topGames: [] });
const ok = (fen: string) => new Response(JSON.stringify(result(fen)), { status: 200 });
const mk = (...responses: ((fen: string) => Response)[]) => {
  let i = 0;
  const f = vi.fn(async (u: RequestInfo | URL) => {
    const fen = decodeURIComponent(String(u).split('fen=')[1]);
    return responses[Math.min(i++, responses.length - 1)](fen);
  });
  const sleep = vi.fn(async () => {});
  const ex = createExplorer({ fetch: f as unknown as typeof fetch, now: () => 0, sleep, signedIn: async () => true });
  return { f, sleep, ex };
};

beforeEach(async () => {
  await db.explorer.clear();
  await db.settings.clear();
  await setToken('tok');
});

describe('token', () => {
  it('trims, and empty clears', async () => {
    await setToken('  x  ');
    expect(await getToken()).toBe('x');
    await setToken('   ');
    expect(await getToken()).toBeUndefined();
    await setToken('y');
    await clearToken();
    expect(await getToken()).toBeUndefined();
  });
});

describe('explorerKey', () => {
  it('ignores the move counters', () => {
    expect(explorerKey('a b KQkq - 3 17')).toBe(explorerKey('a b KQkq - 0 1'));
    expect(explorerKey('a b KQkq - 3 17')).toBe('a b KQkq -');
  });
});

describe('explorer client', () => {
  it('serves cache hits, including transposed counters, without fetching', async () => {
    const { f, ex } = mk(ok);
    await ex.lookup(FEN1);
    await ex.lookup(FEN1.replace('0 1', '5 9'));
    expect(f).toHaveBeenCalledTimes(1);
    expect(await ex.cached(FEN1)).toBeDefined();
  });
  it('spaces network requests by 1000 ms', async () => {
    const { sleep, ex } = mk(ok);
    await Promise.all([ex.lookup(FEN1), ex.lookup(FEN2)]);
    expect(sleep).toHaveBeenCalledWith(1000);
  });
  it('429 then 200 pauses 60 s then succeeds', async () => {
    const { sleep, ex } = mk(() => new Response('{}', { status: 429 }), ok);
    const onPause = vi.fn();
    ex.onPause = onPause;
    expect((await ex.lookup(FEN1)).total).toBe(9);
    expect(sleep).toHaveBeenCalledWith(60000);
    expect(onPause).toHaveBeenCalledWith(60000);
  });
  it('only the run that set onPause clears it', () => {
    const { ex } = mk(ok);
    const first = vi.fn(), second = vi.fn();
    const releaseFirst = ex.holdPause(first);
    const releaseSecond = ex.holdPause(second); // a remount starts a second run
    releaseFirst();
    expect(ex.onPause).toBe(second);
    releaseSecond();
    expect(ex.onPause).toBeUndefined();
  });
  it('429 twice throws RateLimited and caches nothing', async () => {
    const { ex } = mk(() => new Response('{}', { status: 429 }));
    await expect(ex.lookup(FEN1)).rejects.toBeInstanceOf(RateLimited);
    expect(await ex.cached(FEN1)).toBeUndefined();
  });
  it('no pasted token: asks without the header (the server may hold a sign-in token), and its 401 token is TokenMissing', async () => {
    await clearToken();
    const { f, ex } = mk(ok);
    expect(await ex.lookup(FEN1)).toEqual(result(FEN1));
    expect((f.mock.calls[0] as unknown as [string, RequestInit])[1]).toEqual({});
    const m = mk(() => new Response(JSON.stringify({ error: 'token' }), { status: 401 }));
    await expect(m.ex.lookup(FEN2)).rejects.toBeInstanceOf(TokenMissing);
  });
  it('the Lichess database, no pasted token and nobody signed in: TokenMissing without asking the server', async () => {
    await clearToken();
    const q = { ratings: [2000], speeds: ['blitz'] };
    const f = vi.fn(async () => ok(FEN1));
    const signedIn = vi.fn(async () => false);
    const ex = createExplorer({ fetch: f as unknown as typeof fetch, now: () => 0, sleep: async () => {}, signedIn });
    await expect(ex.lookup(FEN1, q)).rejects.toBeInstanceOf(TokenMissing);
    await expect(ex.lookup(FEN2, q)).rejects.toBeInstanceOf(TokenMissing);
    expect(f).not.toHaveBeenCalled();
    expect(signedIn).toHaveBeenCalledTimes(1);
    await setToken('pasted');
    expect(await ex.lookup(FEN1, q)).toEqual(result(FEN1));
  });
  it('the masters need no token: asked with nobody signed in and no pasted token', async () => {
    await clearToken();
    const f = vi.fn(async () => ok(FEN1));
    const signedIn = vi.fn(async () => false);
    const ex = createExplorer({ fetch: f as unknown as typeof fetch, now: () => 0, sleep: async () => {}, signedIn });
    expect(await ex.lookup(FEN1)).toEqual(result(FEN1));
    expect(signedIn).not.toHaveBeenCalled();
  });
  it('a sign-in check that failed (offline, 5xx) is asked again on the next lookup', async () => {
    await clearToken();
    const q = { ratings: [2000], speeds: ['blitz'] };
    const f = vi.fn(async () => ok(FEN1));
    const signedIn = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(true);
    const ex = createExplorer({ fetch: f as unknown as typeof fetch, now: () => 0, sleep: async () => {}, signedIn });
    await expect(ex.lookup(FEN1, q)).rejects.toBeInstanceOf(TokenMissing);
    expect(await ex.lookup(FEN1, q)).toEqual(result(FEN1));
    expect(signedIn).toHaveBeenCalledTimes(2);
  });
  it('a sign-in the server dropped is SignInExpired (a TokenMissing), and the next lookup asks again', async () => {
    await clearToken();
    const { f, ex } = mk(() => new Response(JSON.stringify({ error: 'signin' }), { status: 401 }), ok);
    const e = await ex.lookup(FEN1).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(SignInExpired);
    expect(e).toBeInstanceOf(TokenMissing);
    expect(await ex.lookup(FEN1)).toEqual(result(FEN1));
    expect(f).toHaveBeenCalledTimes(2);
  });
  it('unauthorized stops retries until setToken', async () => {
    const { f, ex } = mk(() => new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }), ok);
    await expect(ex.lookup(FEN1)).rejects.toBeInstanceOf(TokenRejected);
    await expect(ex.lookup(FEN1)).rejects.toBeInstanceOf(TokenRejected);
    expect(f).toHaveBeenCalledTimes(1);
    await setToken('new');
    expect((await ex.lookup(FEN1)).total).toBe(9);
    expect(f).toHaveBeenCalledTimes(2);
  });
});

describe('filtered lookups (the Lichess database)', () => {
  it('ask with the filters, cache apart from masters, and ask again only after 7 days', async () => {
    let t = 0;
    const f = vi.fn(async () => ok(FEN1));
    const ex = createExplorer({ fetch: f as unknown as typeof fetch, now: () => t, sleep: async () => {} });
    const q = { ratings: [1800, 2000], speeds: ['blitz', 'rapid'] };
    await ex.lookup(FEN1, q);
    expect(String((f.mock.calls[0] as unknown as [string])[0])).toBe(`/api/explorer?db=lichess&ratings=1800,2000&speeds=blitz,rapid&fen=${encodeURIComponent(FEN1)}`);
    expect(await ex.cached(FEN1)).toBeUndefined(); // the masters' cache is another row
    t = FRESH_MS - 1;
    expect(await ex.cached(FEN1, q)).toBeDefined();
    await ex.lookup(FEN1, q);
    expect(f).toHaveBeenCalledTimes(1);
    expect(await ex.cached(FEN1, { ...q, speeds: ['blitz'] })).toBeUndefined(); // other filters, other row
    t = FRESH_MS;
    expect(await ex.cached(FEN1, q)).toBeUndefined();
    await ex.lookup(FEN1, q);
    expect(f).toHaveBeenCalledTimes(2);
  });
});
