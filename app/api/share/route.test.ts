import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as list, POST } from '@/app/api/share/route';
import { DELETE as revoke, GET as read } from '@/app/api/share/[id]/route';
import { DELETE as deleteSynced } from '@/app/api/sync/route';
import { sign } from '@/lib/server/session';
import { getLinks, MAX_CREATES_PER_DAY, MAX_LINKS, SHARE_TTL_S } from '@/lib/server/store';
import { MAX_HOMEWORK_LINKS, type Snapshot } from '@/lib/share/snapshot';

// An in-memory Upstash: strings (GET, SET with EX/NX, INCR) and hashes (HSET, HDEL, HGETALL, HLEN), DEL and EXPIRE,
// with expiry on the (fake) clock. Every command is its own request, so concurrent route calls interleave as on Vercel.
type Entry = { v: string | Map<string, string>; until?: number };
function fakeStore() {
  const m = new Map<string, Entry>();
  const live = (k: string) => { const e = m.get(k); if (e?.until !== undefined && e.until <= Date.now()) m.delete(k); return m.get(k); };
  const hash = (k: string) => {
    const e = live(k);
    if (e && typeof e.v === 'string') throw new Error('WRONGTYPE Operation against a key holding the wrong kind of value');
    return e?.v as Map<string, string> | undefined;
  };
  const run = ([cmd, key, ...rest]: (string | number)[]): unknown => {
    const k = String(key);
    if (cmd === 'GET') { const v = live(k)?.v; return typeof v === 'string' ? v : null; }
    if (cmd === 'SET') {
      if (rest.includes('NX') && live(k)) return null;
      const ex = rest.indexOf('EX');
      m.set(k, { v: String(rest[0]), until: ex >= 0 ? Date.now() + Number(rest[ex + 1]) * 1000 : undefined });
      return 'OK';
    }
    if (cmd === 'DEL') return [k, ...rest.map(String)].filter((x) => m.delete(x)).length;
    if (cmd === 'INCR') { const e = live(k); const n = Number(e?.v ?? 0) + 1; m.set(k, { until: e?.until, v: String(n) }); return n; }
    if (cmd === 'EXPIRE') { const e = live(k); if (e) e.until = Date.now() + Number(rest[0]) * 1000; return e ? 1 : 0; }
    if (cmd === 'HSET') { const h = hash(k) ?? new Map(); h.set(String(rest[0]), String(rest[1])); if (!m.has(k)) m.set(k, { v: h }); return 1; }
    if (cmd === 'HDEL') { const h = hash(k); const n = rest.filter((f) => h?.delete(String(f))).length; if (h && !h.size) m.delete(k); return n; }
    if (cmd === 'HGETALL') return [...(hash(k) ?? new Map()).entries()].flat();
    if (cmd === 'HLEN') return hash(k)?.size ?? 0;
    throw new Error(`unexpected ${cmd}`);
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (url !== 'https://kv.test') return new Response(null, { status: 204 }); // a Lichess revoke
    await new Promise((r) => setTimeout(r, 0)); // a round trip: lets concurrent requests interleave
    try { return Response.json({ result: run(JSON.parse(init.body as string)) }); } catch (e) { return Response.json({ error: (e as Error).message }); }
  }));
  return m;
}

const SNAP: Snapshot = {
  name: 'Ana',
  stats: { games: 12, moves: 300, other: 4 },
  leaks: ['missed_fork'],
  rates: [{ tag: 'missed_fork', missed: 3, available: 12 }],
  ledger: [{ tag: 'missed_fork', before: { missed: 5, available: 20 }, since: { missed: 2, available: 20 }, judgement: 'better' }],
  thinking: [{ drill: 'threat', total: 9, recent: { n: 5, pct: 60 }, before: { n: 4, pct: 50 }, change: 'up' }],
  homework: [{ title: 'Week 1', total: 10, firstTry: 7, solved: 9 }],
};
const HW = { title: 'Rook endings', due: '2026-12-07', positions: [{ fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', solution: ['a1a8'] }] };

let cookies: Record<string, string>;
beforeEach(async () => {
  vi.stubEnv('KV_REST_API_URL', 'https://kv.test');
  vi.stubEnv('KV_REST_API_TOKEN', 'kv-secret');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-30T12:00:00Z'));
  cookies = {
    ana: `bs_session=${await sign({ id: 'ana', name: 'Ana' }, 'session', 90 * 864e5)}`,
    bo: `bs_session=${await sign({ id: 'bo', name: 'Bo' }, 'session', 90 * 864e5)}`,
  };
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const create = (who: string | null, body: unknown, type = 'application/json') =>
  POST(new Request('http://localhost/api/share', { method: 'POST', headers: { 'content-type': type, ...(who ? { cookie: cookies[who] } : {}) }, body: typeof body === 'string' ? body : JSON.stringify(body) }));
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const get = (id: string) => read(new Request(`http://localhost/api/share/${id}`), ctx(id));
const del = (who: string, id: string) => revoke(new Request(`http://localhost/api/share/${id}`, { method: 'DELETE', headers: { cookie: cookies[who] } }), ctx(id));

describe('share links', () => {
  it('creates a profile link with a 128-bit id, readable by anyone, without the owner; lists it for the owner', async () => {
    const m = fakeStore();
    const r = await create('ana', { kind: 'profile', data: { ...SNAP, pgn: '1. e4', opponent: 'Bob' } });
    expect(r.status).toBe(201);
    const { id, at } = await r.json();
    expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(m.get(`blindspot:share:${id}`)!.until).toBe(Date.now() + SHARE_TTL_S * 1000);
    const g = await get(id);
    expect(g.headers.get('X-Robots-Tag')).toBe('noindex');
    const body = await g.json();
    expect(body).toEqual({ kind: 'profile', at, data: SNAP }); // unknown fields dropped
    expect(JSON.stringify(body)).not.toContain('ana"'); // no owner id
    expect((await (await list(new Request('http://localhost/api/share', { headers: { cookie: cookies.ana } }))).json()).links)
      .toEqual([{ id, kind: 'profile', at, title: 'Ana' }]);
  });

  it('creates homework only when every position replays, and caps sizes', async () => {
    fakeStore();
    expect((await create('ana', { kind: 'homework', data: HW })).status).toBe(201);
    const illegal = { ...HW, positions: [{ fen: HW.positions[0].fen, solution: ['a1h8'] }] };
    expect((await create('ana', { kind: 'homework', data: illegal })).status).toBe(400);
    expect((await create('ana', { kind: 'homework', data: { ...HW, title: '' } })).status).toBe(400);
    expect((await create('ana', { kind: 'nope', data: HW })).status).toBe(400);
    expect((await create('ana', 'x'.repeat(201_001))).status).toBe(413);
    const big = { ...SNAP, homework: Array.from({ length: 20 }, () => ({ title: 'x'.repeat(80), total: 1, firstTry: 0, solved: 0 })) };
    expect((await create('ana', { kind: 'profile', data: big })).status).toBe(201); // well under the 64 KB cap
    expect((await create('ana', { kind: 'profile', data: { ...SNAP, name: 'x'.repeat(41) } })).status).toBe(400);
  });

  it('needs a sign-in and a JSON body', async () => {
    fakeStore();
    expect((await create(null, { kind: 'profile', data: SNAP })).status).toBe(401);
    expect((await create('ana', JSON.stringify({ kind: 'profile', data: SNAP }), 'text/plain')).status).toBe(415);
  });

  it(`keeps at most ${MAX_LINKS} live profile links, and ${MAX_CREATES_PER_DAY} creations a day`, async () => {
    fakeStore();
    for (let i = 0; i < MAX_LINKS; i++) expect((await create('ana', { kind: 'profile', data: SNAP })).status).toBe(201);
    expect((await create('ana', { kind: 'profile', data: SNAP })).status).toBe(409);
    // revoking frees a place; the day's count still runs, the refused one counted
    const { links } = await (await list(new Request('http://localhost/api/share', { headers: { cookie: cookies.ana } }))).json();
    for (const l of links) expect((await del('ana', l.id)).status).toBe(204);
    for (let i = MAX_LINKS + 1; i < MAX_CREATES_PER_DAY; i++) expect((await create('ana', { kind: 'profile', data: SNAP })).status).toBe(201);
    for (const l of await getLinks('ana', Date.now())) await del('ana', l.id);
    expect((await create('ana', { kind: 'profile', data: SNAP })).status).toBe(429);
    vi.setSystemTime(new Date('2026-12-01T00:00:01Z'));
    expect((await create('ana', { kind: 'profile', data: SNAP })).status).toBe(201);
  });

  it(`W15: homework links have their own cap of ${MAX_HOMEWORK_LINKS}, apart from the profile links`, async () => {
    fakeStore();
    const day = (n: number) => vi.setSystemTime(new Date(`2026-12-0${n}T12:00:00Z`)); // the day's creation count resets
    const make = async (n: number) => { for (let i = 0; i < n; i++) expect((await create('ana', { kind: 'homework', data: HW })).status).toBe(201); };
    day(1);
    await make(MAX_CREATES_PER_DAY);
    day(2);
    await make(MAX_HOMEWORK_LINKS - MAX_CREATES_PER_DAY);
    expect((await create('ana', { kind: 'homework', data: HW })).status).toBe(409);
    expect((await create('ana', { kind: 'profile', data: SNAP })).status).toBe(201); // snapshots keep their own 10
    expect((await getLinks('ana', Date.now())).filter((l) => l.kind === 'homework')).toHaveLength(MAX_HOMEWORK_LINKS);
  });

  it('checks the day\'s count before reading the body: a rejected request counts, and past the limit nothing is replayed', async () => {
    fakeStore();
    for (let i = 0; i < MAX_CREATES_PER_DAY; i++) expect((await create('ana', { kind: 'homework', data: { title: '' } })).status).toBe(400);
    expect((await create('ana', { kind: 'homework', data: HW })).status).toBe(429);
    expect((await create('ana', 'not json')).status).toBe(429);
  });

  it('expires after 30 days: the link reads as expired and leaves the list', async () => {
    fakeStore();
    const { id } = await (await create('ana', { kind: 'profile', data: SNAP })).json();
    vi.setSystemTime(Date.now() + SHARE_TTL_S * 1000 + 1);
    const g = await get(id);
    expect(g.status).toBe(404);
    expect(await g.json()).toEqual({ error: 'expired' });
    expect(await getLinks('ana', Date.now())).toEqual([]);
    expect((await get('not-an-id')).status).toBe(404);
  });

  it('only the owner can revoke; a revoked link is gone', async () => {
    fakeStore();
    const { id } = await (await create('ana', { kind: 'profile', data: SNAP })).json();
    const other = await del('bo', id);
    expect(other.status).toBe(403);
    expect(await other.json()).toEqual({ error: 'account' }); // not "expired", which the page reads as revoked
    expect((await get(id)).status).toBe(200);
    expect((await del('ana', id)).status).toBe(204);
    expect((await get(id)).status).toBe(404);
    expect(await getLinks('ana', 0)).toEqual([]);
  });

  it('concurrent creates are all listed, and together never pass the cap', async () => {
    fakeStore();
    const made = await Promise.all(Array.from({ length: 6 }, () => create('ana', { kind: 'profile', data: SNAP })));
    expect(made.map((r) => r.status)).toEqual(Array(6).fill(201));
    expect(await getLinks('ana', Date.now())).toHaveLength(6);
    const more = await Promise.all(Array.from({ length: 6 }, () => create('ana', { kind: 'profile', data: SNAP })));
    const ok = more.filter((r) => r.status === 201).length;
    expect(more.every((r) => r.status === 201 || r.status === 409)).toBe(true);
    const listed = await getLinks('ana', Date.now());
    expect(listed.length).toBe(6 + ok);
    expect(listed.length).toBeLessThanOrEqual(MAX_LINKS);
    // every share that exists is listed, so it can be revoked
    for (const r of [...made, ...more].filter((x) => x.status === 201)) expect(listed.map((l) => l.id)).toContain((await r.json()).id);
  });

  it('rejects a body that says it is too big before reading it, and the day counter always expires', async () => {
    const m = fakeStore();
    const r = await POST(new Request('http://localhost/api/share', { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': '999999', cookie: cookies.ana }, body: '{}' }));
    expect(r.status).toBe(413);
    await create('ana', { kind: 'profile', data: SNAP });
    const rate = [...m.entries()].find(([k]) => k.startsWith('blindspot:linkrate:ana:'))!;
    expect(rate[1].until).toBe(Date.now() + 24 * 3600 * 1000);
  });

  it('moves an index stored the old way (one JSON string) into the hash', async () => {
    const m = fakeStore();
    m.set('blindspot:links:ana', { v: JSON.stringify([{ id: 'AbCdEfGhIjKlMnOpQrStUv', kind: 'profile', at: Date.now() }]) });
    expect((await getLinks('ana', Date.now())).map((l) => l.id)).toEqual(['AbCdEfGhIjKlMnOpQrStUv']);
    expect(m.get('blindspot:links:ana')!.v).toBeInstanceOf(Map);
  });

  it('"Delete my synced data" deletes every link and the index', async () => {
    const m = fakeStore();
    const a = (await (await create('ana', { kind: 'profile', data: SNAP })).json()).id;
    const b = (await (await create('ana', { kind: 'homework', data: HW })).json()).id;
    const other = (await (await create('bo', { kind: 'profile', data: SNAP })).json()).id;
    expect((await deleteSynced(new Request('http://localhost/api/sync', { method: 'DELETE', headers: { cookie: cookies.ana } }))).status).toBe(204);
    expect((await get(a)).status).toBe(404);
    expect((await get(b)).status).toBe(404);
    expect(m.has('blindspot:links:ana')).toBe(false);
    expect((await get(other)).status).toBe(200);
  });
});
