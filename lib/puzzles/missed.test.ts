import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { db } from '@/lib/db';
import type { Puzzle } from './data';
import { loadQueue } from '@/lib/plan/due';
import { dueMissed, keepCheck, keepMiss, MISSED_PER_DAY, settleMissed } from './missed';
import { settlePuzzle } from './play';
import { getRating } from './rating';

const at = (d: number, h = 12) => new Date(2026, 10, d, h).getTime();
const FEN = '6k1/5ppp/8/8/8/8/5PPP/4R1K1 b - - 0 1';
const puzzle = (id: string, themes = ['fork', 'middlegame']): Puzzle => ({ id, fen: FEN, moves: ['h7h6', 'e1e8'], rating: 1500, themes });
const FILES: Record<string, unknown> = {
  '/puzzles/index.json': { shards: { mix: { 1500: 2 }, fork: { 1500: 2 }, middlegame: { 1500: 1 } } },
  '/puzzles/fork/1500.json': [['p', FEN, 'h7h6 e1e8', 1500, 'fork', ''], ['q', FEN, 'h7h6 e1e8', 1510, 'fork', '']],
};
let online = true;
beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  online = true;
  vi.stubGlobal('fetch', vi.fn(async (path: string) => { if (!online) throw new TypeError('offline'); return { ok: path in FILES, status: 404, json: async () => FILES[path] }; }));
});
afterEach(() => { vi.unstubAllGlobals(); });

it('a missed puzzle comes back whole the next day, and stays this one while no other can be loaded', async () => {
  online = false;
  await settlePuzzle(puzzle('p'), 'rated', { solved: false, timeMs: 1 }, at(1, 20));
  await settlePuzzle(puzzle('ok'), 'rated', { solved: true, timeMs: 1 }, at(1, 20));
  expect(await dueMissed(at(1, 23))).toEqual([]);
  const [m] = await dueMissed(at(2, 8));
  expect(m).toMatchObject({ id: 'p', fresh: false, puzzle: puzzle('p') });
  await settleMissed(m, { solved: true, timeMs: 1 }, at(2, 8));
  expect(await dueMissed(at(3))).toEqual([]);
  expect(await dueMissed(at(28))).toMatchObject([{ id: 'p', fresh: false, puzzle: { id: 'p' } }]);
});

it('once solved, the next visit is a new position on the same idea; missed, that one returns; none of it is rated', async () => {
  await keepMiss(puzzle('p'), at(1));
  const before = await getRating();
  await settleMissed((await dueMissed(at(2)))[0], { solved: true, timeMs: 1 }, at(2));
  const [next] = await dueMissed(at(28));
  expect(next).toMatchObject({ id: 'p', fresh: true, puzzle: { id: 'q', themes: ['fork'] } });
  await settleMissed(next, { solved: false, timeMs: 1, depth: 1, of: 3 }, at(28));
  expect((await db.puzzleAttempts.toArray()).at(-1)).toMatchObject({ mode: 'missed', depth: 1, of: 3 }); // counts in "How far ahead do you see?" (268)
  expect(await dueMissed(at(29))).toMatchObject([{ id: 'p', fresh: true, puzzle: { id: 'q' } }]);
  expect(await getRating()).toEqual(before);
  expect(await db.puzzleAttempts.toArray()).toMatchObject([{ puzzleId: 'p', mode: 'missed', solved: true }, { puzzleId: 'q', mode: 'missed', solved: false, themes: ['fork'] }]);
});

it('holds a bad day to MISSED_PER_DAY, counting what was done today, and skips a broken synced row', async () => {
  for (let i = 0; i < 15; i++) await keepMiss(puzzle(`m${i}`), at(1));
  await db.settings.put({ key: 'missed:bad', value: { due: 0, puzzle: { id: 'bad' } } });
  await db.settings.put({ key: 'missed:worse', value: { due: 0, puzzle: { ...puzzle('worse'), fen: 'not a position' } } });
  const due = await dueMissed(at(2));
  expect(due).toHaveLength(MISSED_PER_DAY);
  await settleMissed(due[0], { solved: false, timeMs: 1 }, at(2));
  expect(await dueMissed(at(2, 13))).toHaveLength(MISSED_PER_DAY - 1);
});

it("a lesson's check is a new position that comes up in Due today a week on, and not before", async () => {
  expect(await keepCheck(puzzle('c'), at(1, 20))).toBe(at(8, 0));
  expect(await dueMissed(at(7, 23))).toEqual([]);
  expect((await loadQueue(at(7, 23))).filter((i) => i.kind === 'missed')).toEqual([]);
  expect(await dueMissed(at(8, 8))).toMatchObject([{ id: 'c', fresh: true, puzzle: { id: 'c' } }]);
  expect((await loadQueue(at(8, 8))).map((i) => [i.kind, i.id])).toEqual([['missed', 'c']]);
  // answered there, it is reviewed like any other: not again the next day, and never rated
  await settleMissed((await dueMissed(at(8, 8)))[0], { solved: true, timeMs: 1 }, at(8, 8));
  expect(await dueMissed(at(9))).toEqual([]);
  expect(await db.puzzleAttempts.toArray()).toMatchObject([{ puzzleId: 'c', mode: 'missed', solved: true }]);
});
