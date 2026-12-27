import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/explorer/route';
import { sign } from '@/lib/server/session';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const req = (fen: string, token?: string) =>
  new Request(`http://localhost/api/explorer?fen=${encodeURIComponent(fen)}`, { headers: token ? { 'X-Lichess-Token': token } : {} });
const mock = (status: number, body: unknown = {}) => {
  const f = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', f);
  return f;
};
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('explorer route', () => {
  it('400 on an invalid FEN', async () => {
    const f = mock(200);
    expect((await GET(req('nonsense', 'abc'))).status).toBe(400);
    expect(f).not.toHaveBeenCalled();
  });
  it('the Lichess database without a token: 401 token, no upstream call', async () => {
    const f = mock(200);
    const r = await GET(new Request(`http://localhost/api/explorer?db=lichess&ratings=2000&speeds=blitz&fen=${encodeURIComponent(START)}`));
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ error: 'token' });
    expect(f).not.toHaveBeenCalled();
  });
  it('the masters without a token: asked with no Authorization header (they need none)', async () => {
    const f = mock(200, { white: 1, draws: 0, black: 0, moves: [] });
    expect((await GET(req(START))).status).toBe(200);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/masters?');
    expect(new Headers(init.headers).has('Authorization')).toBe(false);
  });
  it('the masters asking for a token after all: 401 token, as before', async () => {
    mock(401);
    const r = await GET(req(START));
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ error: 'token' });
  });
  it('forwards the token as a Bearer header only and maps the result', async () => {
    const f = mock(200, {
      white: 6, draws: 3, black: 1,
      moves: [{ uci: 'e2e4', san: 'e4', white: 4, draws: 2, black: 1, averageRating: 2500 }],
      topGames: [{ id: 'g1', white: { name: 'A' }, black: { name: 'B' }, year: 1999, winner: 'white' }, { id: 'g2', white: { name: 'C' }, black: { name: 'D' }, year: 2001, winner: null }],
    });
    const r = await GET(req(START, 'abc'));
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url.startsWith('https://explorer.lichess.ovh/masters?fen=')).toBe(true);
    expect(url).not.toContain('abc');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer abc');
    expect(await r.json()).toEqual({
      fen: START, total: 10,
      moves: [{ uci: 'e2e4', san: 'e4', games: 7, white: 4, draws: 2, black: 1 }],
      topGames: [{ id: 'g1', white: 'A', black: 'B', year: 1999, winner: 'white' }, { id: 'g2', white: 'C', black: 'D', year: 2001, winner: null }],
    });
  });
  it('passes 429 and 401 through without echoing the token', async () => {
    mock(429);
    const r429 = await GET(req(START, 'secret-tok'));
    expect(r429.status).toBe(429);
    expect(await r429.json()).toEqual({ error: 'rate' });
    mock(401, { error: 'bad secret-tok' });
    const r401 = await GET(req(START, 'secret-tok'));
    expect(r401.status).toBe(401);
    const text = await r401.text();
    expect(JSON.parse(text)).toEqual({ error: 'unauthorized' });
    expect(text).not.toContain('secret-tok');
  });
  it('maps upstream 5xx to upstream', async () => {
    mock(503);
    const r = await GET(req(START, 'abc'));
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ error: 'upstream' });
  });
  it('asks the Lichess database with the filters, and refuses unknown filters', async () => {
    const f = mock(200, { white: 1, draws: 0, black: 0, moves: [] });
    const lichess = (extra: string) => new Request(`http://localhost/api/explorer?db=lichess&${extra}&fen=${encodeURIComponent(START)}`, { headers: { 'X-Lichess-Token': 'abc' } });
    expect((await GET(lichess('ratings=1800,2000&speeds=blitz,rapid'))).status).toBe(200);
    const url = new URL((f.mock.calls[0] as unknown as [string])[0]);
    expect(url.pathname).toBe('/lichess');
    expect(url.searchParams.get('ratings')).toBe('1800,2000');
    expect(url.searchParams.get('speeds')).toBe('blitz,rapid');
    expect((await GET(lichess('ratings=1900&speeds=blitz'))).status).toBe(400);
    expect((await GET(lichess('ratings=2000&speeds=blitz,evil'))).status).toBe(400);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('signed in with no pasted token: uses the token kept with the account, and never returns it', async () => {
    vi.stubEnv('KV_REST_API_URL', 'https://kv.test');
    vi.stubEnv('KV_REST_API_TOKEN', 'kv-secret');
    const session = await sign({ id: 'someone', name: 'Someone' }, 'session', 60_000);
    const f = vi.fn(async (url: string) =>
      url === 'https://kv.test' ? Response.json({ result: 'session-tok' }) : Response.json({ white: 1, draws: 0, black: 0, moves: [] }));
    vi.stubGlobal('fetch', f);
    const r = await GET(new Request(`http://localhost/api/explorer?fen=${encodeURIComponent(START)}`, { headers: { cookie: `bs_session=${session}` } }));
    expect(r.status).toBe(200);
    expect(JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toEqual(['GET', 'blindspot:lichess-token:someone']);
    expect(((f.mock.calls[1] as unknown as [string, RequestInit])[1].headers as Record<string, string>).Authorization).toBe('Bearer session-tok');
    expect(await r.text()).not.toContain('session-tok');
    // a pasted token wins; with no session the masters are asked without one
    f.mockClear();
    await GET(new Request(`http://localhost/api/explorer?fen=${encodeURIComponent(START)}`, { headers: { cookie: `bs_session=${session}`, 'X-Lichess-Token': 'pasted' } }));
    expect(f).toHaveBeenCalledTimes(1);
    expect(((f.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Record<string, string>).Authorization).toBe('Bearer pasted');
    f.mockClear();
    expect((await GET(req(START))).status).toBe(200);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('an answer without counts is an upstream error, not a crash', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(null)));
    const r = await GET(new Request(`http://localhost/api/explorer?fen=${encodeURIComponent(START)}`));
    expect(r.status).toBe(502);
    expect(await r.json()).toEqual({ error: 'upstream' });
  });
  it('a kept token Lichess rejects is deleted and answers signin; a rejected pasted token deletes nothing', async () => {
    vi.stubEnv('KV_REST_API_URL', 'https://kv.test');
    vi.stubEnv('KV_REST_API_TOKEN', 'kv-secret');
    const session = await sign({ id: 'someone', name: 'Someone' }, 'session', 60_000);
    const f = vi.fn(async (url: string) =>
      url === 'https://kv.test' ? Response.json({ result: 'revoked-tok' }) : Response.json({ error: 'No such token' }, { status: 401 }));
    vi.stubGlobal('fetch', f);
    const at = (headers: Record<string, string>) => GET(new Request(`http://localhost/api/explorer?fen=${encodeURIComponent(START)}`, { headers }));
    const r = await at({ cookie: `bs_session=${session}` });
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ error: 'signin' });
    const kv = f.mock.calls.filter((c) => (c as unknown as [string])[0] === 'https://kv.test').map((c) => JSON.parse((c as unknown as [string, RequestInit])[1].body as string));
    expect(kv).toEqual([['GET', 'blindspot:lichess-token:someone'], ['DEL', 'blindspot:lichess-token:someone']]);
    f.mockClear();
    const p = await at({ cookie: `bs_session=${session}`, 'X-Lichess-Token': 'pasted' });
    expect(await p.json()).toEqual({ error: 'unauthorized' });
    expect(f).toHaveBeenCalledTimes(1);
  });
});
