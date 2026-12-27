import { afterEach, expect, it, vi } from 'vitest';
import { DELETE, GET, PUT } from '@/app/api/sync/route';
import { sign } from '@/lib/server/session';

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it('deleting synced data also forgets the kept Lichess token and gives it back to Lichess', async () => {
  vi.stubEnv('KV_REST_API_URL', 'https://kv.test');
  vi.stubEnv('KV_REST_API_TOKEN', 'kv-secret');
  const session = await sign({ id: 'someone', name: 'Someone' }, 'session', 60_000);
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    void init;
    return url === 'https://kv.test' ? Response.json({ result: 'kept-tok' }) : new Response(null, { status: 204 });
  });
  vi.stubGlobal('fetch', f);
  const r = await DELETE(new Request('http://localhost/api/sync', { method: 'DELETE', headers: { cookie: `bs_session=${session}` } }));
  expect(r.status).toBe(204);
  const calls = f.mock.calls as unknown as [string, RequestInit][];
  expect(calls.filter(([u]) => u === 'https://kv.test').map(([, i]) => JSON.parse(i.body as string)))
    .toEqual([['GET', 'blindspot:lichess-token:someone'], ['HGETALL', 'blindspot:links:someone'], ['DEL', 'blindspot:sync:someone', 'blindspot:lichess-token:someone', 'blindspot:links:someone']]);
  const revoke = calls.find(([u]) => u === 'https://lichess.org/api/token')!;
  expect(revoke[1].method).toBe('DELETE');
  expect((revoke[1].headers as Record<string, string>).Authorization).toBe('Bearer kept-tok');
});

it('a page that expects another account than the signed-in one is refused, and the store is not touched', async () => {
  vi.stubEnv('KV_REST_API_URL', 'https://kv.test');
  vi.stubEnv('KV_REST_API_TOKEN', 'kv-secret');
  const session = await sign({ id: 'bob', name: 'Bob' }, 'session', 60_000);
  const f = vi.fn(async () => Response.json({ result: null }));
  vi.stubGlobal('fetch', f);
  const req = (method: string, account: string, body?: string) =>
    new Request('http://localhost/api/sync', { method, body, headers: { cookie: `bs_session=${session}`, 'x-sync-account': account } });
  const put = JSON.stringify({ v: 1, at: '2026-12-01T00:00:00Z', z: '' });
  expect([(await GET(req('GET', 'ana'))).status, (await PUT(req('PUT', 'ana', put))).status, (await DELETE(req('DELETE', 'ana'))).status]).toEqual([409, 409, 409]);
  expect(f).not.toHaveBeenCalled();
  expect((await GET(req('GET', 'bob'))).status).toBe(200);
});

/** PUT as Ana on a store that holds `held`; the answer's status, and what was written. */
async function put(body: string, base?: string, held: string | null | 'down' = null) {
  vi.stubEnv('KV_REST_API_URL', 'https://kv.test');
  vi.stubEnv('KV_REST_API_TOKEN', 'kv-secret');
  const written: string[] = [];
  vi.stubGlobal('fetch', async (_u: string, init: RequestInit) => {
    const [cmd, , value] = JSON.parse(init.body as string) as string[];
    if (cmd === 'SET') written.push(value);
    return cmd === 'GET' && held === 'down' ? new Response(null, { status: 500 }) : Response.json({ result: cmd === 'GET' ? held : 'OK' });
  });
  const cookie = `bs_session=${await sign({ id: 'ana', name: 'Ana' }, 'session', 60_000)}`;
  const r = await PUT(new Request('http://localhost/api/sync', { method: 'PUT', body, headers: { cookie, ...(base !== undefined && { 'x-sync-base': base }) } }));
  return [r.status, written.length];
}
const COPY = JSON.stringify({ v: 1, at: '2026-12-02T00:00:00.000Z', z: 'AAAA' });

it('a body that is JSON but no copy is turned away, not an error (178)', async () => {
  for (const body of ['null', '5', '"x"', '[]', '{}', 'not json']) expect(await put(body), body).toEqual([400, 0]);
});

it('an upload merged from an older copy than the one here is refused; without a base it is stored as ever (177)', async () => {
  const held = JSON.stringify({ v: 1, at: '2026-12-01T00:00:00.000Z', z: 'BBBB' });
  expect(await put(COPY, undefined, held)).toEqual([200, 1]); // an app from before the check
  expect(await put(COPY, '2026-12-01T00:00:00.000Z', held)).toEqual([200, 1]);
  expect(await put(COPY, '', null)).toEqual([200, 1]); // the first upload
  expect(await put(COPY, '2026-11-30T00:00:00.000Z', held)).toEqual([412, 0]);
  expect(await put(COPY, '', held)).toEqual([412, 0]);
  expect(await put(COPY, '2026-11-30T00:00:00.000Z', 'down')).toEqual([200, 1]); // can't tell: no upload is held up
});
