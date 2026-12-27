import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { Chess } from 'chess.js';
import { db } from '@/lib/db';
import type { GameRow, MoveClass, MoveRow } from '@/lib/types';
import { RECHECK_RECENT, relabel, retagGames } from './retag';
import { TAGS_VERSION } from './tags';

// 1. e4 (an inaccuracy) e5 2. Nf3 (a mistake) Nc6: white is the user; best moves rebuilt from the move rows (no eval cache)
const CLS: Record<number, [MoveClass, number, number]> = { 1: ['inaccuracy', 55, 43], 3: ['mistake', 55, 30] };

async function seed(errorsFrom?: 'mistake' | 'inaccuracy') {
  const c = new Chess();
  c.loadPgn('1. e4 e5 2. Nf3 Nc6');
  const hist = c.history({ verbose: true });
  const game: GameRow = { id: 'g', source: 'pgn', white: 'a', black: 'b', userColor: 'white', result: '*', date: 42,
    pgn: '', importedAt: 0, analysis: 'done', ...(errorsFrom && { errorsFrom }) };
  const moves: MoveRow[] = hist.map((h, i) => {
    const [cls, winBefore, winAfter] = CLS[i + 1] ?? ['good', 50, 50];
    return { gameId: 'g', ply: i + 1, fen: h.before, san: h.san, uci: h.lan, score: { cp: 0 }, winBefore, winAfter, cls,
      bestUci: new Chess(h.before).moves({ verbose: true })[0].lan };
  });
  await db.games.put(game);
  await db.moves.bulkPut(moves);
  // as analysed at club: only the mistake is a mistake row and a miss
  await db.mistakes.put({ id: 'g:3', gameId: 'g', ply: 3, fen: moves[2].fen, playedUci: 'g1f3', tags: [], winDrop: 25, phase: 'opening', cls: 'mistake' });
  await db.opportunities.bulkPut([1, 3].map((ply) => ({ gameId: 'g', ply, date: 42, phase: 'opening' as const, bad: ply === 3, available: [], missed: [], cls: CLS[ply][0] })));
}

beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); });

it('re-tags a club-analysed game at the strong level from the stored analysis', async () => {
  await seed();
  expect(await retagGames('strong')).toEqual({ games: 1, added: 1, removed: 0 }); // the inaccuracy: a new card
  expect(await db.games.get('g')).toMatchObject({ errorsFrom: 'inaccuracy', recheck: true }); // waits for the deep pass alone
  expect((await db.mistakes.toArray()).map((m) => m.id).sort()).toEqual(['g:1', 'g:3']);
  expect((await db.opportunities.get(['g', 1]))?.bad).toBe(true);
  expect((await retagGames('strong')).games).toBe(0); // already on that definition
});

it('going back to club drops the inaccuracy rows, except one with a review card', async () => {
  await seed('mistake');
  await retagGames('strong');
  await db.cards.put({ id: 'g:1', mistakeId: 'g:1', due: 0, fsrs: {} as never });
  expect(await retagGames('club')).toEqual({ games: 1, added: 0, removed: 0 }); // its card stays
  expect((await db.games.get('g'))?.errorsFrom).toBe('mistake');
  expect((await db.games.get('g'))?.recheck).toBeUndefined(); // back at club: no deep pass waits
  expect((await db.opportunities.get(['g', 1]))?.bad).toBe(false);
  expect((await db.mistakes.toArray()).map((m) => m.id).sort()).toEqual(['g:1', 'g:3']); // the carded one stays
  await db.cards.clear();
  await retagGames('strong');
  expect(await retagGames('club')).toEqual({ games: 1, added: 0, removed: 1 }); // no card yet: it won't become one
  expect((await db.mistakes.toArray()).map((m) => m.id)).toEqual(['g:3']);
});

it('leaves games it cannot rebuild, and games not yet analysed', async () => {
  await seed();
  await db.moves.update(['g', 1], { cls: undefined });
  await db.games.put({ id: 'p', source: 'pgn', white: 'a', black: 'b', userColor: 'white', result: '*', date: 0, pgn: '', importedAt: 0, analysis: 'pending' });
  expect((await retagGames('strong')).games).toBe(0);
  expect((await db.games.get('g'))?.errorsFrom).toBeUndefined();
});

it(`flags only the newest ${RECHECK_RECENT} games for the deep pass, re-tags newest first and yields between slices`, async () => {
  await seed('mistake');
  const g = (await db.games.get('g'))!;
  const moves = await db.moves.where('gameId').equals('g').toArray();
  const n = RECHECK_RECENT + 2;
  for (let i = 0; i < n; i++) {
    await db.games.put({ ...g, id: `g${i}`, date: i });
    await db.moves.bulkPut(moves.map((m) => ({ ...m, gameId: `g${i}` })));
  }
  await db.games.delete('g');
  const order: string[] = [];
  const update = db.games.update.bind(db.games);
  vi.spyOn(db.games, 'update').mockImplementation(((k: string, c: object) => { order.push(k); return update(k, c); }) as typeof db.games.update);
  let clock = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => (clock += 30)); // every game seems to take 30 ms
  const idle = vi.fn((cb: () => void) => setTimeout(cb, 0));
  vi.stubGlobal('requestIdleCallback', idle);
  expect((await retagGames('strong')).games).toBe(n);
  expect(order.slice(0, 3)).toEqual([`g${n - 1}`, `g${n - 2}`, `g${n - 3}`]); // newest first
  const flagged = (await db.games.toArray()).filter((x) => x.recheck).map((x) => x.date).sort((a, b) => a - b);
  expect(flagged).toHaveLength(RECHECK_RECENT);
  expect(flagged[0]).toBe(n - RECHECK_RECENT); // the oldest ones wait for a real re-analysis instead
  expect(idle.mock.calls.length).toBeGreaterThan(n / 3); // gave the page its turn every 50 ms or so
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('new tags alone neither flag a game for the deep pass nor cancel one waiting', async () => {
  await seed('inaccuracy');
  await db.games.update('g', { recheck: true }); // waiting from an earlier switch
  await db.games.put({ ...(await db.games.get('g'))!, id: 'h' });
  await db.games.update('h', { recheck: undefined });
  await db.moves.bulkPut((await db.moves.where('gameId').equals('g').toArray()).map((m) => ({ ...m, gameId: 'h' })));
  expect((await retagGames('strong')).games).toBe(2); // no tagsVersion: both re-tagged
  expect([(await db.games.get('g'))?.recheck, (await db.games.get('h'))?.recheck]).toEqual([true, undefined]);
});

it('re-tags a game on the current definition once its tag set is older (tagsVersion)', async () => {
  await seed('mistake');
  expect((await retagGames('club')).games).toBe(1); // tagged before the positional tags: no tagsVersion
  expect((await db.games.get('g'))?.tagsVersion).toBe(TAGS_VERSION);
  expect((await retagGames('club')).games).toBe(0);
  await db.games.update('g', { tagsVersion: TAGS_VERSION - 1 });
  expect((await retagGames('club')).games).toBe(1);
});

it('a tag-set bump re-tags every game but sends none to the deep pass (no recheck flood)', async () => {
  await seed('inaccuracy');
  const g = (await db.games.get('g'))!;
  const moves = await db.moves.where('gameId').equals('g').toArray();
  const n = RECHECK_RECENT + 2;
  for (let i = 0; i < n; i++) {
    await db.games.put({ ...g, id: `g${i}`, date: i, tagsVersion: TAGS_VERSION - 1 });
    await db.moves.bulkPut(moves.map((m) => ({ ...m, gameId: `g${i}` })));
  }
  await db.games.delete('g');
  expect((await retagGames('strong')).games).toBe(n);
  const all = await db.games.toArray();
  expect(all.every((x) => x.tagsVersion === TAGS_VERSION && x.errorsFrom === 'inaccuracy')).toBe(true);
  expect(all.filter((x) => x.recheck)).toEqual([]);
  expect((await retagGames('strong')).games).toBe(0);
});

it('relabel gives one mistake the labels the re-tag of its whole game will, before that has run', async () => {
  await seed('mistake');
  await retagGames('club');
  const right = await db.mistakes.toArray();
  expect(right.length).toBeGreaterThan(0);
  const wrong = right.map((m) => ({ ...m, tags: ['missed_pin' as const] }));
  expect(await relabel(wrong)).toEqual(wrong); // its game is on today's tag set: taken as stored
  await db.games.update('g', { tagsVersion: TAGS_VERSION - 1 });
  expect(await relabel(wrong)).toEqual(right);
});

it('a new tag set corrects a wrong label and mends a mistake without any; the review card stays', async () => {
  await seed('mistake');
  await db.games.update('g', { tagsVersion: TAGS_VERSION - 1 });
  await db.mistakes.update('g:3', { tags: ['missed_fork'] });
  await db.mistakes.put({ id: 'g:1', gameId: 'g', ply: 1, fen: 'x', winDrop: 12 } as never); // damaged, and no mistake at this level
  await db.cards.bulkPut(['g:1', 'g:3'].map((id) => ({ id, mistakeId: id, due: 7, fsrs: { reps: 4 } as never })));
  expect((await retagGames('club')).games).toBe(1);
  expect((await db.mistakes.get('g:3'))?.tags).not.toContain('missed_fork');
  expect((await db.mistakes.get('g:1'))?.tags).toEqual([]);
  expect((await db.cards.toArray()).map((c) => [c.id, c.due, c.fsrs.reps])).toEqual([['g:1', 7, 4], ['g:3', 7, 4]]);
});
