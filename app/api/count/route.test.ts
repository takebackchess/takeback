import { afterEach, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/count/route';

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const send = (body: string, type = 'application/json') => POST(new Request('http://localhost/api/count', {
  method: 'POST', headers: { 'content-type': type, 'x-forwarded-for': '1.2.3.4' }, body })).then((r) => r.status);

it('adds one to the day, storing nothing about who sent it; anything else is refused', async () => {
  const f = vi.fn(async (...a: [string, RequestInit]) => (void a, Response.json({ result: 1 })));
  vi.stubGlobal('fetch', f);
  expect(await send('"visit"')).toBe(202); // no store here
  vi.stubEnv('KV_REST_API_URL', 'https://kv.test');
  vi.stubEnv('KV_REST_API_TOKEN', 'kv-secret');
  vi.stubEnv('VERCEL_ENV', 'preview');
  expect(await send('"visit"')).toBe(204);
  expect(f.mock.calls.map((c) => JSON.parse(c[1].body as string))).toEqual([['HINCRBY', `blindspot:count:preview:${new Date().toISOString().slice(0, 10)}`, 'visit', 1]]);
  expect([await send('"other"'), await send('{'), await send('"visit"', 'text/plain')]).toEqual([400, 400, 415]);
  f.mockRejectedValue(new Error('down'));
  expect(await send('"visit"')).toBe(202);
  expect(f).toHaveBeenCalledTimes(2);
});
