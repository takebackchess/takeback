import 'fake-indexeddb/auto';
import { expect, it, vi } from 'vitest';
import { CLOCK_KEY, db, loadTombs, mergeTombs, seeTime, TOMB_MS, writeAsIs } from './db';
import { backupTables } from './backup';
import { adoptAccount, buried, deadKeys, deleteSynced, DELETED, gamesOnlyHere, keepPrepLocal, LAST_SYNC_KEY, noteSync, pack, packWithin, PREP_LOCAL_KEY, readSyncResult, rowKey, mendStamps, rowsToAdd, setKeepPrepLocal, syncError, syncNow, UNREACHABLE_AFTER, syncVersion, unpack, unsent, syncHold, unreachableSince, uploadTables, uploadTombs, type Remote } from './sync';
import { sign, verify } from './server/session';

it('packs tables small and back again', async () => {
  const tables = { games: [{ id: 'g1', pgn: '1. e4 e5 '.repeat(500) }] };
  const z = await pack(tables);
  expect(z.length).toBeLessThan(JSON.stringify(tables).length / 5);
  expect(await unpack(z)).toEqual(tables);
});

it('packs move rows by column, keeping which fields each row has', async () => {
  const moves = [{ gameId: 'g', ply: 1, san: 'e4', winBefore: 50.123456789, score: { cp: 20 }, _mt: 5 }, { gameId: 'g', ply: 2, san: 'e5', bestLine: ['c5'], _mt: 6 }, { gameId: 'h', ply: 1, san: 'd4' }];
  const back = await unpack(await pack({ moves, opportunities: [], cards: [{ id: 'x' }] }));
  expect(back).toEqual({ moves: [{ ...moves[0], winBefore: 50.123 }, moves[1], moves[2]], opportunities: [], cards: [{ id: 'x' }] });
});

it('over the limit, the oldest games stay out of the upload, with everything of theirs, and training still goes', async () => {
  const ids = Array.from({ length: 40 }, (_, i) => `lichess:g${i}`);
  const rnd = (i: number) => Array.from({ length: 60 }, (_, k) => Math.imul(i * 97 + k, 2654435761) >>> 0).join(' ');
  const tables = {
    games: ids.map((id, i) => ({ id, date: i, pgn: rnd(i) })), moves: ids.map((gameId) => ({ gameId, ply: 1 })),
    cards: ids.map((id) => ({ id: `${id}:12` })), settings: [{ key: 'puzzleRating', value: 1 }],
  };
  const all = await packWithin(tables, 1e6);
  expect(all.left).toBe(0);
  const { z, left } = await packWithin(tables, Math.floor(all.z.length / 2));
  expect(z.length).toBeLessThanOrEqual(all.z.length / 2);
  expect(left).toBeGreaterThan(15);
  expect(left).toBeLessThan(28);
  const up = await unpack(z);
  expect(up.games.map((g) => g.id)).toEqual(ids.slice(left)); // the newest
  expect(up.moves).toHaveLength(40 - left);
  expect(up.cards.map((c) => c.id)).toEqual(ids.slice(left).map((id) => `${id}:12`));
  expect(up.settings).toEqual(tables.settings);
  await expect(packWithin({ settings: [{ key: 'a', value: rnd(1) }] }, 50)).rejects.toThrow('size');
});

it('matches rows by key, and auto-numbered rows by content', () => {
  expect(rowKey({ gameId: 'g', ply: 3, san: 'e4' }, { keyPath: ['gameId', 'ply'], auto: false })).toBe('["g",3]');
  expect(rowKey({ id: 7, mode: 'rated', at: 1 }, { keyPath: 'id', auto: true })).toBe(rowKey({ id: 2, mode: 'rated', at: 1 }, { keyPath: 'id', auto: true }));
});

it('adds only what this device lacks, and a finished analysis over a pending one', () => {
  const k = { keyPath: 'id', auto: false };
  const local = [{ id: 'a', analysis: 'pending' }, { id: 'b', analysis: 'done', note: 'mine' }];
  const remote = [{ id: 'a', analysis: 'done' }, { id: 'b', analysis: 'done', note: 'theirs' }, { id: 'c', analysis: 'done' }];
  expect(rowsToAdd('games', local, remote, k).map((r) => r.id)).toEqual(['a', 'c']);
  expect(rowsToAdd('lines', local, remote, k).map((r) => r.id)).toEqual(['c']);
});

it('signs session values and rejects tampering, expiry and a missing secret', async () => {
  const t = await sign({ id: 'drnykterstein', name: 'DrNykterstein' }, 'session', 60_000, 's3cret');
  expect(await verify(t, 'session', 's3cret')).toEqual({ id: 'drnykterstein', name: 'DrNykterstein' });
  expect(await verify(t, 'session', 'other')).toBeNull();
  expect(await verify(t.replace(/^./, (c) => (c === 'a' ? 'b' : 'a')), 'session', 's3cret')).toBeNull();
  expect(await verify(await sign({ id: 'x' }, 'session', -1, 's3cret'), 'session', 's3cret')).toBeNull();
  expect(await verify(t, 'session', '')).toBeNull();
  // a sign-in cookie can't be passed off as a session
  expect(await verify(await sign({ verifier: 'v', state: 's', back: '/' }, 'oauth', 60_000, 's3cret'), 'session', 's3cret')).toBeNull();
});

it('a game sent back for analysis here is not flipped back to done by its remote copy', () => {
  const k = { keyPath: 'id', auto: false };
  const local = [{ id: 'a', analysis: 'pending', accuracy: 81 }, { id: 'b', analysis: 'pending' }];
  const remote = [{ id: 'a', analysis: 'done', accuracy: 81 }, { id: 'b', analysis: 'done', accuracy: 70 }];
  expect(rowsToAdd('games', local, remote, k).map((r) => r.id)).toEqual(['b']);
});

it('a self-review redone elsewhere: the newer one wins, an older one does not', () => {
  const k = { keyPath: 'key', auto: false };
  const local = [{ key: 'selfreview:g', value: { marked: [1], at: 10 } }, { key: 'level', value: 'club' }];
  const remote = [{ key: 'selfreview:g', value: { marked: [3], at: 20 } }, { key: 'level', value: 'strong' }];
  expect(rowsToAdd('settings', local, remote, k)).toEqual([remote[0]]);
  expect(rowsToAdd('settings', remote, local, k)).toEqual([]);
});

it('a puzzle cycle played on elsewhere: the newer set row wins, an older one or one without a time does not', () => {
  const k = { keyPath: 'key', auto: false };
  const local = [{ key: 'cycle:set', value: { startedAt: 1, at: 10 } }];
  const remote = [{ key: 'cycle:set', value: { startedAt: 1, at: 20 } }];
  expect(rowsToAdd('settings', local, remote, k)).toEqual([remote[0]]);
  expect(rowsToAdd('settings', remote, local, k)).toEqual([]);
  expect(rowsToAdd('settings', remote, [{ key: 'cycle:set', value: { startedAt: 1 } }], k)).toEqual([]);
});

const byId = { keyPath: 'id', auto: false };
type Stamped = { _mt?: number };

it('per row the later write wins, either way round', () => {
  const local = [{ id: 'c1', due: 5, _mt: 100 }, { id: 'c2', due: 9, _mt: 300 }];
  const remote = [{ id: 'c1', due: 7, _mt: 200 }, { id: 'c2', due: 1, _mt: 250 }, { id: 'c3', due: 2, _mt: 50 }];
  expect(rowsToAdd('cards', local, remote, byId).map((r) => r.id)).toEqual(['c1', 'c3']);
  expect(rowsToAdd('cards', local, local, byId)).toEqual([]); // the same time: nothing to write
});

it('rows from before stamps: added when missing, otherwise this copy stays; a stamped write beats them', () => {
  const k = { keyPath: 'key', auto: false };
  const local = [{ key: 'puzzleRating', value: 1500 }, { key: 'level', value: 'club', _mt: 10 }];
  const remote = [{ key: 'puzzleRating', value: 1800 }, { key: 'level', value: 'strong' }, { key: 'theme', value: 'dark' }];
  expect(rowsToAdd('settings', local, remote, k).map((r) => r.key)).toEqual(['theme']);
  expect(rowsToAdd('settings', local, [{ key: 'puzzleRating', value: 1800, _mt: 5 }], k)).toHaveLength(1);
});

it('a self-review keeps its own clock over stamps', () => {
  const k = { keyPath: 'key', auto: false };
  const local = [{ key: 'selfreview:g', value: { marked: [1], at: 30 }, _mt: 10 }];
  const remote = [{ key: 'selfreview:g', value: { marked: [3], at: 20 }, _mt: 99 }];
  expect(rowsToAdd('settings', local, remote, k)).toEqual([]);
  expect(rowsToAdd('settings', remote, local, k)).toEqual(local);
});

it('a deletion keeps a row from coming back, unless it was written again after', () => {
  const dead = deadKeys([{ t: 'lines', k: '["l1"]', at: 500 }, { t: 'lines', k: '["l2"]', at: 500 }, { t: 'games', k: '["l3"]', at: 1 }], 'lines');
  const remote = [{ id: 'l1', _mt: 400 }, { id: 'l2', _mt: 600 }, { id: 'l3' }];
  expect(rowsToAdd('lines', [], remote, byId, dead).map((r) => r.id)).toEqual(['l2', 'l3']);
  // deleted on the other device: this device's older or unstamped copy goes, one written since stays
  expect([{ id: 'l1' }, { id: 'l1', _mt: 499 }, { id: 'l1', _mt: 500 }].map((r) => buried(r, byId, dead))).toEqual([true, true, false]);
  // and a copy written after the deletion replaces the one deleted here
  expect(rowsToAdd('lines', [{ id: 'l2', _mt: 1 }], remote, byId, dead).map((r) => r.id)).toEqual(['l2', 'l3']);
});

it('auto-numbered rows match by content, stamps aside', () => {
  const k = { keyPath: 'id', auto: true };
  expect(rowKey({ id: 1, at: 5, _mt: 9 }, k)).toBe(rowKey({ id: 4, at: 5 }, k));
  expect(rowsToAdd('puzzleAttempts', [{ id: 1, at: 5, _mt: 9 }], [{ id: 4, at: 5, _mt: 20 }], k)).toEqual([]);
});

it('tombstones: the latest per row, none past 90 days, junk dropped', () => {
  const now = TOMB_MS * 2;
  const out = mergeTombs([[{ t: 'lines', k: 'a', at: now - 10 }, { t: 'lines', k: 'old', at: now - TOMB_MS - 1 }], [{ t: 'lines', k: 'a', at: now - 5 }, { t: 1 } as never]], now);
  expect(out).toEqual([{ t: 'lines', k: 'a', at: now - 5 }]);
});

const memStorage = (store = new Map<string, string>()) => {
  // Object.keys lists the stored keys, as a browser's does
  vi.stubGlobal('localStorage', new Proxy({ getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
    { ownKeys: () => [...store.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) }));
  return store;
};

it('writes stamp rows, an unchanged write keeps its time, and a deletion is recorded once it commits', async () => {
  memStorage();
  const now = Date.now() + 864e5; // past any stamp an earlier test left on the clock
  const stamp = async (id: string) => ((await db.lines.get(id)) as Stamped | undefined)?._mt;
  vi.useFakeTimers({ now, toFake: ['Date'] });
  try {
    await db.open();
    await db.lines.put({ id: 'l1', gameId: 'g' } as never);
    expect(await stamp('l1')).toBe(now);
    vi.setSystemTime(now + 1000);
    await db.lines.put({ id: 'l1', gameId: 'g' } as never);
    expect(await stamp('l1')).toBe(now);
    await db.lines.update('l1', { gameId: 'h' });
    expect(await stamp('l1')).toBe(now + 1000);
    // deleted and written again in one go (a game analysed again): no tombstone
    await db.transaction('rw', db.lines, async () => { await db.lines.delete('l1'); await db.lines.put({ id: 'l1', gameId: 'h' } as never); });
    expect(loadTombs()).toEqual([]);
    await db.lines.delete('l1');
    // within one millisecond the clock still moves on: the delete and the write above took now + 1001 and + 1002
    expect(loadTombs()).toEqual([{ t: 'lines', k: '["l1"]', at: now + 1003 }]);
    // sync and restore write rows as they come and record nothing
    await db.transaction('rw', db.lines, async (tx) => { writeAsIs(tx); await db.lines.bulkPut([{ id: 'l2', gameId: 'g', _mt: 7 }, { id: 'l3', gameId: 'g' }] as never); });
    expect((await db.lines.toArray()).map((r) => (r as Stamped)._mt)).toEqual([7, undefined]);
    await db.transaction('rw', db.lines, async (tx) => { writeAsIs(tx); await db.lines.clear(); });
    expect(loadTombs()).toHaveLength(1);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    await db.lines.clear();
  }
});

it('an array rewritten with the same content keeps its time; a stamp seen from a device ahead moves the clock on', async () => {
  memStorage();
  const now = Date.now() + 2 * 864e5;
  vi.useFakeTimers({ now, toFake: ['Date'] });
  try {
    await db.open();
    await db.settings.put({ key: 'plan:shown', value: { day: 'd', ids: ['a', 'b'] } });
    vi.setSystemTime(now + 1000);
    await db.settings.put({ key: 'plan:shown', value: { day: 'd', ids: ['a', 'b'] } });
    expect(((await db.settings.get('plan:shown')) as Stamped)._mt).toBe(now);
    seeTime(now + 864e5); // a device whose clock runs a day ahead
    await db.settings.put({ key: 'plan:shown', value: { day: 'd', ids: ['c'] } });
    expect(((await db.settings.get('plan:shown')) as Stamped)._mt).toBe(now + 864e5 + 1);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    await db.settings.clear();
  }
});

it('a sync takes the newer remote row, applies a remote deletion, and pushes both back', async () => {
  memStorage(new Map([[LAST_SYNC_KEY, '2026-11-01T00:00:00Z']])); // not this device's first sync
  const now = Date.now();
  await db.open();
  await db.transaction('rw', db.lines, async (tx) => {
    writeAsIs(tx);
    await db.lines.bulkPut([{ id: 'a', gameId: 'old', _mt: now - 50 }, { id: 'b', gameId: 'g', _mt: now - 50 }, { id: 'c', gameId: 'mine', _mt: now - 10 }] as never);
  });
  const z = await pack({ lines: [{ id: 'a', gameId: 'new', _mt: now - 20 }, { id: 'c', gameId: 'theirs', _mt: now - 40 }], [DELETED]: [{ t: 'lines', k: '["b"]', at: now - 30 }] });
  let pushed = '';
  vi.stubGlobal('fetch', async (_u: string, init: RequestInit) => {
    if (init.method === 'PUT') pushed = String(init.body);
    return Response.json(init.method === 'GET' ? { v: db.verno, at: new Date(now).toISOString(), z } : { ok: true });
  });
  try {
    await syncNow();
    expect((await db.lines.toArray()).map((r) => [r.id, r.gameId])).toEqual([['a', 'new'], ['c', 'mine']]);
    const back = await unpack((JSON.parse(pushed) as Remote).z);
    expect(back.lines.map((r) => r.id)).toEqual(['a', 'c']);
    expect(back[DELETED]).toEqual([{ t: 'lines', k: '["b"]', at: now - 30 }]);
  } finally {
    vi.unstubAllGlobals();
    await db.lines.clear();
  }
});

it('a game deleted on another device takes its opening-gap row along', async () => {
  memStorage(new Map([[LAST_SYNC_KEY, '2026-11-01T00:00:00Z']]));
  const now = Date.now(), ids = ['x', 'y'];
  await db.transaction('rw', db.games, async (tx) => {
    writeAsIs(tx);
    await db.games.bulkPut(ids.map((id) => ({ id, _mt: now - 50 })) as never);
  });
  await db.gaps.bulkPut(ids.map((gameId) => ({ gameId, userColor: 'white', gap: 'setup', sans: [] })) as never);
  const z = await pack({ [DELETED]: [{ t: 'games', k: '["x"]', at: now - 30 }] });
  vi.stubGlobal('fetch', async (_u: string, init: RequestInit) => Response.json(init.method === 'GET' ? { v: db.verno, at: new Date(now).toISOString(), z } : { ok: true }));
  try {
    await syncNow();
    expect((await db.games.toArray()).map((g) => g.id)).toEqual(['y']);
    expect((await db.gaps.toArray()).map((g) => g.gameId)).toEqual(['y']);
  } finally {
    vi.unstubAllGlobals();
    await Promise.all([db.games.clear(), db.gaps.clear()]);
  }
});

const byKey = { keyPath: 'key', auto: false };
const set = (key: string, value: unknown, _mt?: number) => (_mt === undefined ? { key, value } : { key, value, _mt });

it('what a row holds beats the clock: more reviews, more rated puzzles, a finished analysis', () => {
  // the remote copy is newer every time, and loses every time
  const card = (reps: number, last: number) => ({ due: 1, reps, last_review: last });
  expect(rowsToAdd('settings', [set('endgame:k', card(12, 5), 10)], [set('endgame:k', card(1, 9), 99)], byKey)).toEqual([]);
  expect(rowsToAdd('settings', [set('repertoire:l', card(3, 5), 10)], [set('repertoire:l', card(3, 9), 1)], byKey)).toHaveLength(1); // a tie on reviews: the later review
  // a line that asks for another move starts over with its old card kept: not fewer reviews than the copy from before
  const over = { ...card(1, 9), answer: 'd2d4', past: { e2e4: card(8, 5) } };
  expect(rowsToAdd('settings', [set('repertoire:l', over, 10)], [set('repertoire:l', card(8, 5), 1)], byKey)).toEqual([]);
  expect(rowsToAdd('settings', [set('repertoire:l', card(8, 5), 1)], [set('repertoire:l', over, 10)], byKey)).toHaveLength(1);
  expect(rowsToAdd('cards', [{ id: 'c', fsrs: card(5, 5), _mt: 10 }], [{ id: 'c', fsrs: card(1, 9), _mt: 99 }], byId)).toEqual([]);
  expect(rowsToAdd('settings', [set('puzzleRating', { rating: 1900, n: 400 }, 10)], [set('puzzleRating', { rating: 1510, n: 1 }, 99)], byKey)).toEqual([]);
  expect(rowsToAdd('games', [{ id: 'g', analysis: 'done', accuracy: 88, _mt: 10 }], [{ id: 'g', analysis: 'pending', _mt: 99 }], byId)).toEqual([]);
  // a game sent back for analysis keeps its accuracy: an edit, so the clock decides
  expect(rowsToAdd('games', [{ id: 'g', analysis: 'done', accuracy: 88, _mt: 10 }], [{ id: 'g', analysis: 'pending', accuracy: 88, _mt: 99 }], byId)).toHaveLength(1);
});

it('a game lesson finished on either device stays finished; your place in it is the later one', () => {
  const k = 'gameLesson:opera', done = { at: 0, total: 9, done: true, found: {} }, going = { at: 3, total: 9, done: false, found: { 2: 'first' } };
  const both = { ...going, done: true };
  expect(rowsToAdd('settings', [set(k, done, 10)], [set(k, going, 99)], byKey)).toEqual([set(k, both, 99)]);
  expect(rowsToAdd('settings', [set(k, going, 99)], [set(k, done, 10)], byKey)).toEqual([set(k, both, 99)]);
  expect(rowsToAdd('settings', [set(k, going, 99)], [set(k, done, 10)], byKey, undefined, true)).toEqual([set(k, both, 99)]); // a first sync
  expect(rowsToAdd('settings', [set(k, done, 99)], [set(k, going, 10)], byKey)).toEqual([]);
  expect(rowsToAdd('settings', [set(k, going, 10)], [set(k, { ...going, at: 5 }, 99)], byKey)).toHaveLength(1); // neither done: the later
});

it('homework done on two devices keeps every position, whichever synced last', () => {
  const k = 'homework:abc', hw = (results: object) => ({ id: 'abc', title: 'Forks', added: 1, results });
  const yes = { first: true, solved: true }, late = { first: false, solved: true }, shown = { first: false, solved: false, shown: true };
  const phone = hw({ 0: yes, 1: yes, 2: shown }), laptop = hw({ 0: late, 2: yes, 3: shown });
  const both = hw({ 0: late, 1: yes, 2: late, 3: shown });
  expect(rowsToAdd('settings', [set(k, phone, 10)], [set(k, laptop, 99)], byKey)).toEqual([set(k, both, 99)]);
  expect(rowsToAdd('settings', [set(k, laptop, 99)], [set(k, phone, 10)], byKey)).toEqual([set(k, both, 99)]);
  expect(rowsToAdd('settings', [set(k, both, 99)], [set(k, phone, 10)], byKey)).toEqual([]); // settled: nothing left to write
});

it('training starts merge to the earliest per pattern; finished seasons merge; the later running season wins', () => {
  const [starts] = rowsToAdd('settings', [set('trainingStarts', { fork: 5, pin: 9 }, 10)], [set('trainingStarts', { fork: 7, pin: 2, skewer: 8 }, 1)], byKey);
  expect(starts).toEqual({ key: 'trainingStarts', value: { fork: 5, pin: 2, skewer: 8 }, _mt: 10 });
  expect(rowsToAdd('settings', [set('trainingStarts', { fork: 5 })], [set('trainingStarts', { fork: 7 }, 99)], byKey)).toEqual([]);
  const [hist] = rowsToAdd('settings', [set('seasonHistory', [{ start: 1 }, { start: 3 }])], [set('seasonHistory', [{ start: 2 }, { start: 3 }])], byKey);
  expect((hist.value as { start: number }[]).map((s) => s.start)).toEqual([3, 2, 1]);
  expect(rowsToAdd('settings', [set('season', { start: 20 }, 1)], [set('season', { start: 10 }, 99)], byKey)).toEqual([]);
  expect(rowsToAdd('settings', [set('season', { start: 20 }, 99)], [set('season', { start: 30 }, 1)], byKey)).toHaveLength(1);
});

it('tournament events merge one per id: a device behind loses no event, and a removal sticks (U12)', () => {
  const ev = (id: string, at?: number, more = {}) => ({ id, start: '2026-12-20', days: 1, name: id, prep: [], ...(at && { at }), ...more });
  // this laptop is behind and wrote last; the phone added e2 and changed e1 since
  const [row] = rowsToAdd('settings', [set('tournaments', [ev('e1', 5)], 99)], [set('tournaments', [ev('e1', 7, { name: 'new' }), ev('e2', 8)], 50)], byKey);
  expect(row.value).toEqual([ev('e1', 7, { name: 'new' }), ev('e2', 8)]);
  expect(row._mt).toBe(99);
  // removed here after the other device's last change to it: it stays removed
  expect(rowsToAdd('settings', [set('tournaments', [ev('e1', 9, { removed: true })], 99)], [set('tournaments', [ev('e1', 7)], 120)], byKey)).toEqual([]);
  // and removed there: it goes here too
  const gone = rowsToAdd('settings', [set('tournaments', [ev('e1', 7), ev('e2', 8)], 120)], [set('tournaments', [ev('e1', 9, { removed: true })], 99)], byKey);
  expect(gone.map((r) => r.value)).toEqual([[ev('e1', 9, { removed: true }), ev('e2', 8)]]);
  // nothing new on either side: no write
  expect(rowsToAdd('settings', [set('tournaments', [ev('e1', 5)], 99)], [set('tournaments', [ev('e1', 5)], 10)], byKey)).toEqual([]);
});

it("a device's first sync takes the server's copy unless its own has more behind it", () => {
  const local = [set('level', 'club', 99), set('puzzleRating', { rating: 1900, n: 50 }, 99), set('theme', 'dark', 99)];
  const remote = [set('level', 'strong'), set('puzzleRating', { rating: 1500, n: 2 }), set('theme', 'dark', 5)];
  expect(rowsToAdd('settings', local, remote, byKey, undefined, true).map((r) => r.key)).toEqual(['level']);
  expect(rowsToAdd('settings', local, remote, byKey)).toEqual([]);
});

// Two devices on one test database: each keeps its rows and its localStorage while the other is "in use".
type Device = { rows: Record<string, Record<string, unknown>[]>; store: Map<string, string> };
async function switchTo(d: Device) {
  memStorage(d.store);
  await db.transaction('rw', backupTables(), async (tx) => {
    writeAsIs(tx);
    for (const t of backupTables()) { await t.clear(); await t.bulkPut(d.rows[t.name] ?? []); }
  });
}
async function leave(d: Device) {
  d.rows = Object.fromEntries(await Promise.all(backupTables().map(async (t) => [t.name, await t.toArray()])));
}
const valueOf = async (key: string) => (await db.settings.get(key))?.value;

it.each([
  ['the desktop synced before', true],
  ['the desktop never synced', false],
])('a phone started fresh does not overwrite the desktop: %s', async (_name, desktopSynced) => {
  const day = 864e5, now = Date.now() + 3 * day;
  const card = (reps: number, last: number) => ({ due: last + day, reps, last_review: last });
  // desktop A: months of data from before stamps
  const a: Device = {
    store: new Map(desktopSynced ? [[LAST_SYNC_KEY, '2026-11-01T00:00:00Z']] : []),
    rows: {
      games: [{ id: 'g1', analysis: 'done', accuracy: 88, critical: [12], date: 1 }],
      cards: [{ id: 'm1', mistakeId: 'm1', due: 5, fsrs: card(5, now - 9 * day) }],
      settings: [
        set('puzzleRating', { rating: 1900, n: 400 }),
        set('endgame:k1', card(12, now - 10 * day)),
        set('repertoire:l1', card(8, now - 10 * day)),
        set('trainingStarts', { fork: now - 100 * day, pin: now - 90 * day }),
        set('season', { start: now - 20 * day, end: now + 22 * day, tags: ['fork'], baseline: {} }),
        set('seasonHistory', [{ start: now - 200 * day, end: now - 158 * day, tags: ['pin'], baseline: {}, results: [], games: 30 }]),
      ],
    },
  };
  let server: Remote | null = desktopSynced ? { v: db.verno, at: '2026-11-01T00:00:00Z', z: await pack(a.rows) } : null;
  vi.stubGlobal('fetch', async (_u: string, init: RequestInit) => {
    if (init.method === 'PUT') server = JSON.parse(String(init.body)) as Remote;
    return Response.json(init.method === 'GET' ? server : { ok: true });
  });
  vi.useFakeTimers({ now, toFake: ['Date'] });
  try {
    await db.open();
    // phone B, fresh: one puzzle, the same game and another imported, one endgame played, then sign-in and sync
    const b: Device = { store: new Map(), rows: {} };
    await switchTo(b);
    await db.games.bulkPut([{ id: 'g1', analysis: 'pending', date: 1 }, { id: 'g2', analysis: 'pending', date: 2 }] as never);
    await db.cards.put({ id: 'm1', mistakeId: 'm1', due: 1, fsrs: card(1, now) } as never);
    await db.settings.bulkPut([set('puzzleRating', { rating: 1510, n: 1 }), set('endgame:k1', card(1, now)), set('trainingStarts', { fork: now, skewer: now })]);
    await syncNow();
    await leave(b);

    vi.setSystemTime(now + day);
    await switchTo(a);
    await syncNow();
    expect(await valueOf('puzzleRating')).toEqual({ rating: 1900, n: 400 });
    expect(((await valueOf('endgame:k1')) as { reps: number }).reps).toBe(12);
    expect(((await valueOf('repertoire:l1')) as { reps: number }).reps).toBe(8);
    expect((await db.cards.get('m1'))?.fsrs.reps).toBe(5);
    expect(await db.games.get('g1')).toMatchObject({ analysis: 'done', accuracy: 88, critical: [12] });
    expect(await db.games.get('g2')).toBeDefined();
    expect(await valueOf('trainingStarts')).toEqual({ fork: now - 100 * day, pin: now - 90 * day, skewer: now });
    expect(((await valueOf('season')) as { start: number }).start).toBe(now - 20 * day);
    expect(await valueOf('seasonHistory')).toHaveLength(1);
    await leave(a);

    // and the phone, syncing again, comes round to the desktop's state
    await switchTo(b);
    await syncNow();
    expect(await valueOf('puzzleRating')).toEqual({ rating: 1900, n: 400 });
    expect(await db.games.get('g1')).toMatchObject({ analysis: 'done', accuracy: 88 });
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    await Promise.all(db.tables.map((t) => t.clear()));
  }
});

it('records every sync: the share of the limit used, or why it failed', async () => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  try {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 401 }));
    await expect(syncNow()).rejects.toThrow('signin');
    expect(readSyncResult()?.error).toBe('signin');
    vi.stubGlobal('fetch', async (_u: string, init: RequestInit) => Response.json(init.method === 'GET' ? null : { ok: true }));
    const r = await syncNow();
    expect(r.used).toBeGreaterThan(0);
    expect(readSyncResult()).toEqual({ at: r.at, used: r.used });
    // the server already holds exactly this: read, not sent again
    let server: string | null = null, puts = 0;
    vi.stubGlobal('fetch', async (_u: string, init: RequestInit) => { if (init.method === 'PUT') { puts++; server = String(init.body); } return new Response(server ?? 'null'); });
    await syncNow();
    await syncNow();
    expect(puts).toBe(1);
    vi.stubGlobal('fetch', async () => new Response(null, { status: 502 }));
    await expect(syncNow()).rejects.toThrow('store');
    expect(readSyncResult()).toMatchObject({ error: 'store', used: r.used }); // the last known share stays
  } finally {
    vi.unstubAllGlobals();
  }
  // a bug (a TypeError in the merge) is an error, not "offline"; a request that never got an answer is unreachable
  expect([syncError(new TypeError('x is undefined')), syncError(new Error('size')), syncError(new Error('IDB'))]).toEqual(['store', 'size', 'store']);
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('fetch', async () => { throw new TypeError('fetch failed'); });
  try {
    await expect(syncNow()).rejects.toThrow('offline');
  } finally {
    vi.unstubAllGlobals();
  }
});

it('shows an unreachable server after a few failures in a row while online; offline never hides a failure; a sync clears it', async () => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  let online = true;
  vi.stubGlobal('navigator', { get onLine() { return online; } });
  const noAnswer = async () => { throw new TypeError('fetch failed'); };
  const ok = async (_u: string, init: RequestInit) => Response.json(init.method === 'GET' ? null : { ok: true });
  try {
    expect(syncError(new Error('offline'))).toBe('unreachable');
    vi.stubGlobal('fetch', noAnswer);
    await expect(syncNow()).rejects.toThrow('offline');
    const first = readSyncResult()!;
    expect(first).toMatchObject({ error: 'unreachable', fails: 1, since: first.at });
    await expect(syncNow()).rejects.toThrow();
    expect(unreachableSince(readSyncResult())).toBeUndefined(); // two: maybe a blip
    await expect(syncNow()).rejects.toThrow();
    expect(readSyncResult()?.fails).toBe(UNREACHABLE_AFTER);
    expect(unreachableSince(readSyncResult())).toBe(first.at); // since the first of them

    online = false; // really offline now: quiet, and the failure stays
    await expect(syncNow()).rejects.toThrow();
    expect(unreachableSince(readSyncResult())).toBe(first.at);

    online = true;
    vi.stubGlobal('fetch', ok);
    await syncNow();
    expect(unreachableSince(readSyncResult())).toBeUndefined();
    expect(readSyncResult()?.error).toBeUndefined();

    // offline after a success is recorded, not shown; a server failure is not hidden by what follows
    online = false;
    vi.stubGlobal('fetch', noAnswer);
    await expect(syncNow()).rejects.toThrow();
    expect(readSyncResult()?.error).toBe('offline');
    online = true;
    vi.stubGlobal('fetch', async () => new Response(null, { status: 502 }));
    await expect(syncNow()).rejects.toThrow('store');
    online = false;
    await expect(syncNow()).rejects.toThrow();
    expect(readSyncResult()?.error).toBe('store');
    online = true;
    vi.stubGlobal('fetch', noAnswer);
    await expect(syncNow()).rejects.toThrow();
    await expect(syncNow()).rejects.toThrow();
    expect(readSyncResult()).toMatchObject({ error: 'store', fails: 2 }); // until the third
    await expect(syncNow()).rejects.toThrow();
    expect(readSyncResult()?.error).toBe('unreachable');
  } finally {
    vi.unstubAllGlobals();
    await Promise.all(db.tables.map((t) => t.clear()));
  }
});

it('V14: prep sheets kept on this device stay out of uploads, and no device loses its copies', async () => {
  const sheet = (event: string) => ({ event, name: 'Opp', at: 1, sides: [] });
  expect(uploadTables({ settings: [set('prep:a', sheet('R1')), set('level', 'club')] }, true)).toEqual({ settings: [set('level', 'club')] });
  expect(uploadTables({ settings: [set('prep:a', sheet('R1'))] }, false).settings).toHaveLength(1);
  // W23/W24: a parsed repertoire never goes up; the repertoire itself stays here with the switch on
  const books = { settings: [set('repbook:x', { pgn: '1. e4 *' }), set('repbook-parsed:x', { v: '2' }), set('level', 'club')] };
  expect(uploadTables(books, false).settings!.map((r) => r.key)).toEqual(['repbook:x', 'level']);
  expect(uploadTables(books, true).settings!.map((r) => r.key)).toEqual(['level']);
  // a repertoire card's key and its attempts name the position: kept here with the switch on
  const drilled = { settings: [set('repertoire:white:fen', { due: 1, reps: 1 }), set('repair:white:fen', { fen: 'fen', answer: 'e2e4', at: 1 })], puzzleAttempts: [{ puzzleId: 'repertoire:white:fen', mode: 'repertoire', at: 1 }, { puzzleId: 'p', mode: 'rated', at: 1 }] };
  expect(uploadTables(drilled, false)).toEqual(drilled);
  expect(uploadTables(drilled, true)).toEqual({ settings: [], puzzleAttempts: [drilled.puzzleAttempts[1]] });
  const tombs = [{ t: 'settings', k: 'repertoire:white:fen', at: 1 }, { t: 'settings', k: 'level', at: 1 }];
  expect(uploadTombs(tombs, true)).toEqual([tombs[1]]);
  expect(uploadTombs(tombs, false)).toEqual(tombs);

  const stamp = Date.now() - 1000;
  const synced = { settings: [set('prep:a', sheet('R1'), stamp)] };
  let server: Remote | null = { v: db.verno, at: '2026-11-01T00:00:00Z', z: await pack(synced) };
  vi.stubGlobal('fetch', async (_u: string, init: RequestInit) => {
    if (init.method === 'PUT') server = JSON.parse(String(init.body)) as Remote;
    return Response.json(init.method === 'GET' ? server : { ok: true });
  });
  const uploaded = async () => ((await unpack(server!.z)).settings ?? []).map((r) => r.key);
  // both devices have synced the sheet before
  const a: Device = { store: new Map([[LAST_SYNC_KEY, '2026-11-01T00:00:00Z']]), rows: structuredClone(synced) };
  const b: Device = { store: new Map([[LAST_SYNC_KEY, '2026-11-01T00:00:00Z']]), rows: { settings: [...synced.settings, set('prep:b', sheet('R2'), stamp)] } };
  try {
    await db.open();
    await switchTo(a);
    await setKeepPrepLocal(true);
    await syncNow();
    expect(await uploaded()).toEqual([PREP_LOCAL_KEY]); // the switch goes up, the sheet does not
    expect(await valueOf('prep:a')).toBeDefined();
    await leave(a);

    // the other device takes the switch, keeps both its sheets, and uploads neither
    await switchTo(b);
    await syncNow();
    expect(await keepPrepLocal()).toBe(true);
    expect((await db.settings.toArray()).map((r) => r.key).sort()).toEqual(['prep:a', 'prep:b', PREP_LOCAL_KEY]);
    expect(await uploaded()).toEqual([PREP_LOCAL_KEY]);
    await leave(b);

    // back on the first, nothing was lost; turned off, its sheet syncs again
    await switchTo(a);
    await syncNow();
    expect(await valueOf('prep:a')).toBeDefined();
    await setKeepPrepLocal(false);
    await syncNow();
    expect((await uploaded()).sort()).toEqual(['prep:a', PREP_LOCAL_KEY]);
  } finally {
    vi.unstubAllGlobals();
    await Promise.all(db.tables.map((t) => t.clear()));
  }
});

// what AutoSync's timer does on each tick while you're signed in
const tick = async (id: string) => { if (!syncHold(id)) await syncNow(id); };
const server = (state: { z: string | null; pushed: string[] }) => vi.stubGlobal('fetch', async (_u: string, init: RequestInit) => {
  if (init.method === 'PUT') state.pushed.push(String(init.body));
  if (init.method === 'DELETE') state.z = null;
  return Response.json(init.method === 'GET' ? state.z && { v: db.verno, at: '2026-11-01T00:00:00Z', z: state.z } : { ok: true });
});

it("another account signed in here: nothing syncs on its own; merging is a first sync without the old account's deletions; clearing only downloads", async () => {
  const store = memStorage();
  const srv = { z: null as string | null, pushed: [] as string[] };
  server(srv);
  await db.open();
  try {
    await db.lines.bulkPut([{ id: 'a', gameId: 'ana' }, { id: 'b', gameId: 'ana' }] as never);
    await syncNow('ana');
    await db.lines.delete('b'); // ana's deletion, not yet synced
    expect(loadTombs()).toHaveLength(1);
    expect([syncHold('ana'), syncHold('bob')]).toEqual([null, 'other']);
    await deleteSynced('bob'); // deleting bob's server copy meanwhile: still nothing of ana's goes up without a choice
    expect(syncHold('bob')).toBe('other');
    // bob's account holds other copies of both rows; the timer uploads nothing of ana's into it
    srv.z = await pack({ lines: [{ id: 'a', gameId: 'bob', _mt: 1 }, { id: 'b', gameId: 'bob', _mt: 1 }] });
    srv.pushed = [];
    await tick('bob');
    expect(srv.pushed).toEqual([]);
    // merge: ana's sync state is gone, so the server's copy wins and her deletion doesn't reach bob's rows
    await adoptAccount('bob', false);
    expect([syncHold('bob'), loadTombs(), store.has(LAST_SYNC_KEY), store.has('blindspot:pulled')]).toEqual([null, [], false, false]);
    await tick('bob');
    expect((await db.lines.toArray()).map((r) => [r.id, r.gameId])).toEqual([['a', 'bob'], ['b', 'bob']]);
    expect((await unpack((JSON.parse(srv.pushed[0]) as Remote).z))[DELETED]).toEqual([]);
    // clear: this device's rows go, the account's arrive
    expect(syncHold('carl')).toBe('other');
    srv.z = await pack({ lines: [{ id: 'c', gameId: 'carl' }] });
    await db.settings.put({ key: 'lichessToken', value: 'bobs' }); // a secret: never synced, and not carl's to use
    for (const k of ['session', 'week', 'lesson:fork']) store.set(`blindspot:${k}`, 'bobs');
    await adoptAccount('carl', true);
    expect([...store].filter(([, v]) => v === 'bobs')).toEqual([]); // nor bob's day and lessons
    await tick('carl');
    expect((await db.lines.toArray()).map((r) => r.id)).toEqual(['c']);
    expect(await db.settings.get('lichessToken')).toBeUndefined();
  } finally {
    vi.unstubAllGlobals();
    await db.lines.clear();
  }
});

it('deleting the synced data stops the timer from uploading it again; a sync by hand turns it back on and is not a first', async () => {
  memStorage();
  const srv = { z: null as string | null, pushed: [] as string[] };
  server(srv);
  await db.open();
  try {
    await db.lines.put({ id: 'a', gameId: 'old' } as never);
    await tick('ana');
    await deleteSynced();
    localStorage.removeItem(LAST_SYNC_KEY); // as Settings does
    expect(syncHold('ana')).toBe('off'); // deleted without a name, as an older version kept it
    srv.pushed = [];
    await tick('ana');
    expect([srv.z, srv.pushed]).toEqual([null, []]);
    // meanwhile another device uploaded an older copy; this device's later edit stays
    await db.lines.put({ id: 'a', gameId: 'mine' } as never);
    srv.z = await pack({ lines: [{ id: 'a', gameId: 'theirs', _mt: 1 }] });
    await syncNow('ana');
    expect(syncHold('ana')).toBe(null);
    expect((await db.lines.toArray()).map((r) => r.gameId)).toEqual(['mine']);
  } finally {
    vi.unstubAllGlobals();
    await db.lines.clear();
  }
});

it('with storage blocked, the account and a deletion still hold for this page', async () => {
  const blocked = () => { throw new Error('blocked'); };
  vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked });
  server({ z: null, pushed: [] });
  await db.open();
  try {
    await syncNow('dora');
    expect([syncHold('dora'), syncHold('eve')]).toEqual([null, 'other']);
    await deleteSynced('dora');
    expect(syncHold('dora')).toBe('off');
  } finally {
    vi.unstubAllGlobals();
  }
});

it('a page signed in as another account than the cookie (another tab signed in again) stops and records nothing', async () => {
  memStorage();
  const f = vi.fn(async (_u: string, init: RequestInit) => {
    expect((init.headers as Record<string, string>)['X-Sync-Account']).toBe('fay');
    return Response.json({ error: 'account' }, { status: 409 });
  });
  vi.stubGlobal('fetch', f);
  try {
    await expect(syncNow('fay')).rejects.toThrow('account');
    expect([syncHold('fay'), readSyncResult()]).toEqual(['stale', null]);
    await tick('fay');
    expect(f).toHaveBeenCalledTimes(1); // no retry
  } finally {
    vi.unstubAllGlobals();
  }
});

it('says how many games only this device has after checking with the account, and nothing it could not check', async () => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  await Promise.all(backupTables().map((t) => t.clear()));
  await adoptAccount('me', false);
  let server: string | null = null, net = true;
  const f = vi.fn(async (_u: string, init: RequestInit) => {
    if (!net) throw new TypeError('offline');
    if (init.method === 'PUT') server = String(init.body);
    return Response.json(init.method === 'GET' ? JSON.parse(server ?? 'null') : { ok: true });
  });
  vi.stubGlobal('fetch', f);
  const held = async () => (((await unpack(JSON.parse(server!).z)).games ?? []) as { id: string }[]).map((g) => g.id).sort();
  const game = (id: string, date: number, big = false) => ({ id, date, importedAt: 1, pgn: big ? Buffer.from(crypto.getRandomValues(new Uint8Array(60_000))).toString('base64') : id });
  await db.games.bulkAdd([game('a', 1), game('b', 2)] as never);
  expect(await gamesOnlyHere('me')).toBe(0);
  // a game restored from a backup, or stored by an import that ran during a sync: imported before the last sync, by its date
  await db.games.add(game('restored', 3) as never);
  expect(await gamesOnlyHere('me')).toBe(0);
  expect(await held()).toEqual(['a', 'b', 'restored']); // known, not guessed
  // another device filled the account with newer games since: the oldest here have no room there any more
  const theirs = Array.from({ length: 60 }, (_, i) => game(`t${i}`, 100 + i, true));
  server = JSON.stringify({ v: syncVersion(), at: '', z: await pack({ games: theirs }) });
  const only = await gamesOnlyHere('me');
  const there = new Set(await held());
  expect(only).toBeGreaterThanOrEqual(3);
  expect(only).toBe((await db.games.toArray()).filter((g) => !there.has(g.id)).length);
  noteSync({ at: '', error: 'store' });
  expect(readSyncResult()?.left).toBe(only); // a failed sync doesn't make them safe
  net = false;
  expect(await gamesOnlyHere('me')).toBeUndefined();
  net = true;
  await db.games.clear();
  server = null;
  await db.settings.bulkPut([{ key: 'prepLocal', value: true }, { key: 'prep:1', value: {} }]);
  expect(await gamesOnlyHere('me')).toBeUndefined(); // prep sheets kept off the account
  const calls = f.mock.calls.length;
  expect(await gamesOnlyHere('someone else')).toBeUndefined();
  expect(f.mock.calls.length).toBe(calls); // and a held sync is not started
  await Promise.all(backupTables().map((t) => t.clear()));
  vi.unstubAllGlobals();
}, 60_000);

// a clock that was wrong for one visit (109)
const YEAR = 365 * 864e5;
/** A server that says what time it is, as every real answer does. */
const dated = (state: { z: string }) => vi.stubGlobal('fetch', async (_u: string, init: RequestInit) => {
  if (init.method === 'PUT') state.z = (JSON.parse(String(init.body)) as Remote).z;
  return Response.json(init.method === 'GET' ? { v: db.verno, at: '2026-11-01T00:00:00Z', z: state.z } : { ok: true }, { headers: { date: new Date().toUTCString() } });
});
const synced = () => new Map([[LAST_SYNC_KEY, '2026-11-01T00:00:00Z']]);

it('only a stamp more than a day ahead is changed: every other row is the very same one', () => {
  const now = 1_800_000_000_000, limit = now + 864e5;
  const rows = [{ key: 'a' }, { key: 'b', _mt: 5 }, { key: 'c', _mt: now }, { key: 'd', _mt: limit }, { key: 'e', _mt: 'x' }];
  mendStamps(rows, now, limit).forEach((r, i) => expect(r).toBe(rows[i]));
  expect(mendStamps([{ key: 'f', value: 1, _mt: now + YEAR }], now, limit)).toEqual([{ key: 'f', value: 1, _mt: now }]);
  const far = [{ key: 'f', _mt: now + YEAR }];
  expect(mendStamps(far, now, Infinity)[0]).toBe(far[0]); // no word from the server: nothing changes
});

it('ordinary data comes through a sync with the server\'s clock exactly as without it', async () => {
  const t = Date.now();
  const local = { settings: [set('a', 1, t - 5000), set('b', 1), set('c', 1, t + 3_600_000)], puzzleAttempts: [{ id: 1, puzzleId: 'p', mode: 'rated', solved: true, timeMs: 1, at: t, _mt: t }] };
  const z = await pack({ settings: [set('a', 2, t - 1000), set('b', 2), set('c', 2, t), set('d', 2, t - 9000)], [DELETED]: [{ t: 'settings', k: rowKey(set('gone', 1), byKey), at: t - 10 }] });
  try {
    const run = async (serve: (s: { z: string; pushed: string[] }) => unknown) => {
      serve({ z, pushed: [] });
      await switchTo({ rows: structuredClone(local), store: synced() });
      await syncNow();
      return { settings: await db.settings.toArray(), attempts: await db.puzzleAttempts.toArray(), tombs: loadTombs() };
    };
    const plain = await run(server), withClock = await run(dated);
    expect(withClock).toEqual(plain);
    expect(withClock.settings.map((r) => r.value)).toEqual([2, 1, 1, 2]);
    expect(withClock.tombs).toHaveLength(1);
  } finally {
    vi.unstubAllGlobals();
    await Promise.all(db.tables.map((x) => x.clear()));
  }
});

it('after a visit with the clock a year ahead, the other device can change a setting again, and so can the first', async () => {
  const t = Date.now(), ahead = t + YEAR;
  const srv = { z: await pack({ settings: [set('moveOn', true, ahead)] }) };
  dated(srv);
  const stampsUp = async () => ((await unpack(srv.z)).settings ?? []).map((r) => r._mt as number);
  try {
    const phone: Device = { rows: { settings: [set('moveOn', true, ahead)] }, store: synced() };
    await switchTo(phone);
    await syncNow();
    expect(Math.max(...(await stampsUp()))).toBeLessThan(Date.now() + 864e5);
    await db.settings.put({ key: 'moveOn', value: false });
    await syncNow();
    await syncNow();
    expect(await valueOf('moveOn')).toBe(false);

    // the device that had the wrong clock: its rows, its answers and its own clock mark are a year ahead
    const store = synced().set(CLOCK_KEY, String(ahead));
    const answer = { puzzleId: 'p', mode: 'rated', solved: true, timeMs: 1, at: ahead };
    await switchTo({ rows: { settings: [set('jokes', false, ahead)], puzzleAttempts: [{ id: 1, ...answer, _mt: ahead }] }, store });
    await syncNow();
    expect(await valueOf('moveOn')).toBe(false);
    expect(await valueOf('jokes')).toBe(false); // what it changed on that visit stays
    expect(await db.puzzleAttempts.toArray()).toMatchObject([answer]);
    expect(Number(store.get(CLOCK_KEY))).toBeLessThan(Date.now() + 864e5);
    await db.settings.put({ key: 'sound', value: false });
    expect((await db.settings.get('sound') as unknown as { _mt: number })._mt).toBeLessThan(Date.now() + 864e5);
  } finally {
    vi.unstubAllGlobals();
    await Promise.all(db.tables.map((x) => x.clear()));
  }
});

it('what is deleted with the clock ahead stays deleted on both devices, and what was made again stays (242)', async () => {
  for (const days of [3, 200]) {
    const t = Date.now(), ahead = days * 864e5, book = (id: string, at: number) => set(`prep:${id}`, 1, at);
    const srv = { z: await pack({ settings: [book('a', t - 1000), book('b', t - 1000), book('c', t - 1000)] }) };
    dated(srv);
    try {
      const store = synced();
      await switchTo({ rows: { settings: [book('a', t - 1000), book('b', t - 1000), book('c', t - 1000)] }, store });
      const clock = vi.spyOn(Date, 'now').mockImplementation(() => t + ahead);
      await db.settings.delete('prep:a');
      await db.settings.delete('prep:c');
      await db.settings.put({ key: 'prep:c', value: 2 });
      await syncNow();
      clock.mockRestore();
      const keys = async () => ((await unpack(srv.z)).settings ?? []).map((r) => r.key).sort();
      expect(await keys()).toEqual(['prep:b', 'prep:c']);
      await switchTo({ rows: { settings: [book('a', t - 1000), book('b', t - 1000), book('c', t - 1000)] }, store: synced() });
      await syncNow();
      expect((await db.settings.toArray()).map((r) => r.key).sort()).toEqual(['prep:b', 'prep:c']);
      expect(await valueOf('prep:c')).toBe(2);
      expect(await keys()).toEqual(['prep:b', 'prep:c']);
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
      await Promise.all(db.tables.map((x) => x.clear()));
    }
  }
});

it('the first upload of a device with its clock ahead carries no date from the future (243)', async () => {
  const srv = { z: '' };
  dated(srv);
  try {
    await switchTo({ rows: { settings: [set('moveOn', true, Date.now() + 3 * 864e5)] }, store: new Map() });
    await syncNow();
    expect((await unpack(srv.z)).settings?.[0]._mt).toBeLessThanOrEqual(Date.now());
  } finally {
    vi.unstubAllGlobals();
    await Promise.all(db.tables.map((x) => x.clear()));
  }
});

it('a device days behind can change a setting it received (245)', async () => {
  const t = Date.now(), srv = { z: await pack({ settings: [set('moveOn', true, t - 1000)] }) };
  dated(srv);
  try {
    await switchTo({ rows: { settings: [set('moveOn', false, t - 9e8)] }, store: synced() });
    vi.spyOn(Date, 'now').mockImplementation(() => t - 5 * 864e5);
    await syncNow();
    expect(await valueOf('moveOn')).toBe(true);
    await db.settings.put({ key: 'moveOn', value: false });
    await syncNow();
    expect(await valueOf('moveOn')).toBe(false);
    expect((await unpack(srv.z)).settings?.[0].value).toBe(false);
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await Promise.all(db.tables.map((x) => x.clear()));
  }
});

it('syncing is off for the account whose synced data was deleted here; the next person chooses, also after a wipe (253)', async () => {
  const store = synced();
  server({ z: null, pushed: [] });
  try {
    await switchTo({ rows: {}, store });
    await deleteSynced('ana');
    expect([syncHold('ana'), syncHold('bob')]).toEqual(['off', 'other']);
    store.delete('blindspot:syncAccount'); // the wipe of one who stays signed in keeps the off switch alone
    expect([syncHold('ana'), syncHold('bob')]).toEqual(['off', 'other']); // what ana does here next never goes up as bob's
    await adoptAccount('bob', false);
    expect([syncHold('bob'), store.has('blindspot:syncOff')]).toEqual([null, false]);
  } finally { vi.unstubAllGlobals(); }
});

it('a deletion dated a year ahead removes nothing', async () => {
  const t = Date.now(), tomb = { t: 'settings', k: rowKey(set('prep:a', 1), byKey), at: t + YEAR };
  dated({ z: await pack({ [DELETED]: [tomb] }) });
  try {
    await switchTo({ rows: { settings: [set('prep:a', 1, t)] }, store: synced().set('blindspot:deleted', JSON.stringify([tomb])) });
    await syncNow();
    expect(await valueOf('prep:a')).toBe(1);
    expect(loadTombs()).toEqual([]);
  } finally {
    vi.unstubAllGlobals();
    await Promise.all(db.tables.map((x) => x.clear()));
  }
});

it('a mistake without labels, read as one with none, is uploaded once and not again at every sync', async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  const row = (id: string, more = {}) => ({ id, gameId: 'g', ply: 1, _mt: 5, ...more }), rows = [row('g:1'), row('g:3', { tags: ['missed_pin'] })];
  let server: Remote | null = { v: db.verno, at: '2026-11-01T00:00:00Z', z: await pack({ mistakes: rows }) }, puts = 0;
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('fetch', async (_u: string, init: RequestInit) => {
    if (init.method === 'PUT') { server = JSON.parse(String(init.body)) as Remote; puts++; }
    return Response.json(init.method === 'GET' ? server : { ok: true });
  });
  try {
    await db.transaction('rw', db.mistakes, async (tx) => { writeAsIs(tx); await db.mistakes.bulkPut(rows as never); });
    await syncNow();
    await syncNow();
    const after = puts;
    expect((await syncNow()).added).toBe(0);
    await syncNow();
    expect(puts).toBe(after);
    expect((await db.mistakes.toArray()).map((m) => [m.id, m.tags, (m as { _mt?: number })._mt])).toEqual([['g:1', [], 5], ['g:3', ['missed_pin'], 5]]); // same stamps: not a change
  } finally {
    vi.unstubAllGlobals();
    await Promise.all(db.tables.map((t) => t.clear()));
  }
});

it('112: only what was written here since the last sync counts as unsent, not the rows a sync brought', async () => {
  memStorage();
  const srv = { z: await pack({ lines: [{ id: 'theirs', gameId: 'g', _mt: 5 }] }) as string | null, pushed: [] as string[] };
  server(srv);
  await db.open();
  try {
    await syncNow('ana');
    expect(await db.lines.get('theirs')).toBeDefined();
    expect(unsent()).toBe(false);
    await db.lines.put({ id: 'mine', gameId: 'g' } as never);
    expect(unsent()).toBe(true);
    // a request cut off as the page is left: nothing recorded, and still unsent
    const before = readSyncResult();
    vi.stubGlobal('fetch', async () => { throw new TypeError('cut off'); });
    await expect(syncNow('ana', true)).rejects.toThrow('offline');
    expect([readSyncResult(), unsent()]).toEqual([before, true]);
    server(srv);
    await syncNow('ana', true);
    expect(unsent()).toBe(false);
    expect((await unpack((JSON.parse(srv.pushed.at(-1)!) as Remote).z)).lines.map((r) => r.id).sort()).toEqual(['mine', 'theirs']);
  } finally {
    vi.unstubAllGlobals();
    await db.lines.clear();
  }
});

it('177: another device uploads between the download and the upload: both changes reach the server', async () => {
  memStorage();
  await db.open();
  await db.lines.put({ id: 'mine', gameId: 'g' } as never);
  let held: Remote = { v: syncVersion(), at: '2026-12-01T00:00:00.000Z', z: await pack({}) }, refused = 0;
  const other: Remote = { v: syncVersion(), at: '2026-12-01T00:00:01.000Z', z: await pack({ lines: [{ id: 'theirs', gameId: 'g', _mt: 5 }] }) };
  vi.stubGlobal('fetch', async (_u: string, init: RequestInit) => {
    if (init.method === 'GET') { const r = Response.json(held); if (!refused) held = other; return r; } // it lands right after the first download
    const base = (init.headers as Record<string, string>)['X-Sync-Base'];
    if (base !== undefined && base !== held.at) { refused++; return Response.json({ error: 'changed' }, { status: 412 }); }
    held = JSON.parse(String(init.body)) as Remote;
    return Response.json({ ok: true });
  });
  try {
    const r = await syncNow('ana');
    expect([refused, r.added]).toEqual([1, 1]);
    expect((await unpack(held.z)).lines.map((x) => x.id).sort()).toEqual(['mine', 'theirs']);
    expect((await db.lines.toCollection().primaryKeys()).sort()).toEqual(['mine', 'theirs']);
    expect(readSyncResult()?.error).toBeUndefined();
  } finally {
    vi.unstubAllGlobals();
    await db.lines.clear();
  }
});
