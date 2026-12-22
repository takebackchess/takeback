import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/feedback/route';
import { FEEDBACK_MAX_BODY, FEEDBACK_MAX_CHARS, FEEDBACK_PER_HOUR } from '@/lib/feedback';

// An in-memory Upstash with just what the route uses: SET (EX, NX), INCR, LPUSH, LTRIM.
let kv: Map<string, string | string[]>;
beforeEach(() => {
  kv = new Map();
  vi.stubEnv('KV_REST_API_URL', 'https://kv.test');
  vi.stubEnv('KV_REST_API_TOKEN', 'kv-secret');
  vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'abc123');
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    const [cmd, key, ...rest] = JSON.parse(init.body as string) as (string | number)[];
    const k = String(key);
    let result: unknown = 'OK';
    if (cmd === 'SET') { if (rest.includes('NX') && kv.has(k)) result = null; else kv.set(k, String(rest[0])); }
    else if (cmd === 'INCR') { result = Number(kv.get(k) ?? 0) + 1; kv.set(k, String(result)); }
    else if (cmd === 'LPUSH') { const l = [String(rest[0]), ...((kv.get(k) as string[]) ?? [])]; kv.set(k, l); result = l.length; }
    else if (cmd === 'LTRIM') kv.set(k, (kv.get(k) as string[]).slice(Number(rest[0]), Number(rest[1]) + 1));
    else throw new Error(`unexpected ${cmd}`);
    return Response.json({ result });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const send = (body: unknown, ip = '1.2.3.4', type = 'application/json') => POST(new Request('http://localhost/api/feedback', {
  method: 'POST',
  headers: { 'content-type': type, 'x-forwarded-for': `${ip}, 10.0.0.1`, 'user-agent': 'TestBrowser/1' },
  body: typeof body === 'string' ? body : JSON.stringify(body),
}));

describe('POST /api/feedback', () => {
  it('stores the message with its context, newest first, and drops unknown fields', async () => {
    expect((await send({ text: ' first ', path: '/games', locale: 'de', theme: 'dark', viewport: '390x844', owner: 'x' })).status).toBe(200);
    expect((await send({ text: 'second' })).status).toBe(200);
    const list = (kv.get('feedback') as string[]).map((s) => JSON.parse(s));
    expect(list.map((r) => r.text)).toEqual(['second', 'first']);
    expect(list[1]).toMatchObject({ path: '/games', locale: 'de', theme: 'dark', viewport: '390x844', ua: 'TestBrowser/1', commit: 'abc123' });
    expect(list[1]).not.toHaveProperty('owner');
  });

  it('turns away a missing, blank, too long or non-JSON message', async () => {
    for (const body of [{}, { text: 5 }, { text: '   ' }, { text: 'x'.repeat(FEEDBACK_MAX_CHARS + 1) }, 'not json', null]) {
      expect((await send(body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await send({ text: 'x'.repeat(FEEDBACK_MAX_CHARS) })).status).toBe(200);
    expect((await send({ text: '"'.repeat(FEEDBACK_MAX_CHARS) })).status).toBe(200); // escaping doubles it: still fits
    expect((await send({ text: 'hi', pad: 'x'.repeat(FEEDBACK_MAX_BODY) })).status).toBe(413);
    expect((await send({ text: 'hi' }, '1.2.3.4', 'text/plain')).status).toBe(415);
  });

  it('strips control characters but newline and tab before storing', async () => {
    expect((await send({ text: 'line one\n\tline two\u001b[2J\u0007\u009b', path: '/x\u001b]0;pwned\u0007' })).status).toBe(200);
    const [r] = (kv.get('feedback') as string[]).map((s) => JSON.parse(s));
    expect(r.text).toBe('line one\n\tline two[2J');
    expect(r.path).toBe('/x]0;pwned');
    expect((await send({ text: '\u001b\u0007' })).status).toBe(400); // nothing left once stripped
  });

  it('allows a few sends per address an hour', async () => {
    for (let i = 0; i < FEEDBACK_PER_HOUR; i++) expect((await send({ text: `n${i}` })).status).toBe(200);
    expect((await send({ text: 'one more' })).status).toBe(429);
    expect((await send({ text: 'elsewhere' }, '5.6.7.8')).status).toBe(200);
  });

  it('503 when no store is set up', async () => {
    vi.stubEnv('KV_REST_API_URL', '');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
    expect((await send({ text: 'hi' })).status).toBe(503);
  });
});
