import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Tag } from '@/lib/analysis/tags';
import { db } from '@/lib/db';
import { PuzzleLoadError } from '@/lib/puzzles/data';
import { measured } from '@/lib/rates';
import type { AttemptRow, MistakeRow, MoveRow, OpportunityRow } from '@/lib/types';
import { OWN_MIN, type Pos } from './lesson';
import { TooFewError, buildLesson, isStrong, markOf, pickOwn, readyLesson, stillFits, teaches } from './load';

const at = (d: number, h = 12) => new Date(2026, 10, d, h).getTime();
const FEN = '6k1/5ppp/8/8/8/8/5PPP/4R1K1 b - - 0 1';
const WHITE = ['6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1', '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', '6k1/5ppp/8/8/8/8/5PPP/2R3K1 w - - 0 1'];
const shard = (key: string, n: number, themes = key) => Array.from({ length: n }, (_, i) => [`${key}${i}`, FEN, 'h7h6 e1e8', 1500, themes, '']);
const FILES: Record<string, unknown> = {
  '/puzzles/index.json': { shards: { fork: { 1500: 12 }, pin: { 1500: 12 }, mateIn2: { 1500: 12 }, backRankMate: { 1500: 2 } } },
  '/puzzles/fork/1500.json': shard('fork', 12),
  '/puzzles/pin/1500.json': shard('pin', 12),
  '/puzzles/mateIn2/1500.json': shard('mateIn2', 12),
  '/puzzles/backRankMate/1500.json': shard('backRankMate', 2, 'backRankMate mateIn2'), // as most back-rank mates are
};
const BEST = ['e1e8', 'd1d8', 'c1c8']; // the rook to the back rank, in each of WHITE
const mistake = (id: string, tags: Tag[], winDrop: number, fen = WHITE[0]): MistakeRow =>
  ({ id, gameId: id.split(':')[0], ply: Number(id.split(':')[1]), fen, playedUci: 'g1h1', bestUci: BEST[WHITE.indexOf(fen)], tags, winDrop, phase: 'middlegame', cls: 'mistake' });
const games = (tag: Tag, missed: number, of: number): OpportunityRow[] => Array.from({ length: of }, (_, i) => {
  let gameId = `${tag}${i}`; while (measured(gameId)) gameId += '~'; // the half of the games that picks the leaks
  return { gameId, ply: 1, date: at(1), phase: 'middlegame', bad: i < missed, available: [tag], missed: i < missed ? [tag] : [] };
});
const idOf = (p: Pos) => ('m' in p ? p.m.id : p.p.id);
let online = true;

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  online = true;
  vi.stubGlobal('fetch', vi.fn(async (path: string) => { if (!online) throw new TypeError('offline'); return { ok: path in FILES, status: 404, json: async () => FILES[path] }; }));
});
afterEach(() => { vi.unstubAllGlobals(); });

// first: once loaded, a puzzle file is kept for the visit (lib/puzzles/data.ts), online or not
it('offline with nothing of your own: no lesson, and the reason', async () => {
  online = false;
  await expect(buildLesson('missed_fork', at(2))).rejects.toThrow(PuzzleLoadError);
});

// second, still with no puzzle file loaded: a fetch here would be the lesson asking for a puzzle on its pattern
it('a pattern with no puzzle themes is your own mistakes alone: no puzzle asked for, no example, no check', async () => {
  online = false;
  const other = (id: string, file: string) => ({ ...mistake(id, ['missed_fork'], 10), fen: `6k1/5ppp/8/8/8/8/5PPP/${file} w - - 0 1`, bestUci: file === 'R5K1' ? 'a1a8' : 'b1b8' });
  await db.mistakes.bulkAdd([mistake('g1:10', ['wrong_trade'], 40), mistake('g1:20', ['wrong_trade'], 30, WHITE[1]), mistake('g1:30', ['wrong_trade'], 20, WHITE[2]),
    other('g2:10', 'R5K1'), other('g2:20', '1R4K1')]);
  const l = await buildLesson('wrong_trade', at(2), () => 0);
  expect([l.try!, ...l.guided].map(idOf)).toEqual(['g1:10', 'g1:20']); // with three, one guided: the third goes into the mix
  expect([l.try!, ...l.guided].every((p) => p.on)).toBe(true);
  expect(l.mixed.map(idOf).sort()).toEqual(['g1:30', 'g2:10', 'g2:20']); // your third, and the other patterns; no puzzle stands in
  expect(l.example).toBeUndefined();
  expect(l.check).toBeUndefined();
  expect(fetch).not.toHaveBeenCalled();
});

it('with fewer than three of your own on such a pattern: no lesson, and how many there are', async () => {
  await db.mistakes.bulkAdd([mistake('g1:10', ['passive_piece'], 40), mistake('g1:20', ['missed_fork'], 30, WHITE[1])]);
  const few = await buildLesson('passive_piece', at(2)).catch((e) => e);
  expect(few).toBeInstanceOf(TooFewError);
  expect(few).toMatchObject({ have: 1, need: OWN_MIN });
  await expect(buildLesson('conversion', at(2))).rejects.toMatchObject({ have: 0, need: 3 });
  expect(fetch).not.toHaveBeenCalled();
});

it('asks for a pawn break only where one is best, and calls technique only what wins no material by itself (284, 285)', () => {
  const at284 = '1r3k2/2pQ1n2/3p4/2p1p3/P3P3/1P6/7K/8 w - - 0 1', at285 = '8/4k3/2R1n1p1/4p3/4N2P/1r6/5PK1/8 w - - 0 1';
  expect(teaches('pawn_break', { fen: at284, bestUci: 'd7c7' }, [])).toBe(false);
  expect(teaches('pawn_break', { fen: at284, bestUci: 'b3b4' }, [])).toBe(true);
  const fork = ['c6e6', 'e7e6', 'e4c5', 'e6d5', 'c5b3'];
  expect(teaches('endgame_technique', { fen: at285, bestUci: 'c6e6' }, fork)).toBe(false);
  expect(teaches('conversion', { fen: at285, bestUci: 'c6e6' }, fork)).toBe(false);
  expect(teaches('endgame_technique', { fen: at285, bestUci: 'c6a6' }, ['c6a6', 'b3b2', 'g2g3'])).toBe(true);
  expect(teaches('endgame_technique', { fen: '8/P7/8/8/8/4k3/8/K7 w - - 0 1', bestUci: 'a7a8q' }, ['a7a8q'])).toBe(true); // a pawn that queens is technique
  expect(teaches('missed_fork', { fen: at285, bestUci: 'c6e6' }, fork)).toBe(true);
});

it('strong already: a chance in ten recent games with at most one in ten missed, and training that says so too', () => {
  expect(isStrong({ missed: 1, available: 12 }, { missed: 0, available: 0 })).toBe(false); // never trained: the explanation is not skipped
  expect(isStrong({ missed: 1, available: 12 }, { missed: 0, available: 4 })).toBe(false); // too few tries to say
  expect(isStrong({ missed: 1, available: 12 }, { missed: 1, available: 5 })).toBe(true);
  expect(isStrong({ missed: 1, available: 12 }, { missed: 2, available: 10 })).toBe(true);
  expect(isStrong({ missed: 1, available: 12 }, { missed: 3, available: 10 })).toBe(false);
  expect(isStrong({ missed: 2, available: 12 }, { missed: 0, available: 10 })).toBe(false);
  expect(isStrong({ missed: 0, available: 9 }, { missed: 0, available: 10 })).toBe(false); // too few games to say
});

it('takes your own mistakes on the pattern: the least reviewed first, then the costliest, one per position, no time scramble', () => {
  const list = [mistake('a:1', ['missed_fork'], 20), mistake('b:1', ['missed_fork'], 50, WHITE[1]), mistake('c:1', ['missed_fork'], 90), mistake('d:1', ['missed_fork', 'time_trouble'], 99, WHITE[2]),
    mistake('e:1', ['hung_piece'], 30, WHITE[2]), { ...mistake('f:1', ['missed_fork'], 99, WHITE[2]), bestUci: undefined }];
  expect(pickOwn('missed_fork', list, false)).toEqual({ on: [list[2], list[1]], off: [list[4]] }); // a:1 is c:1's position again
  expect(pickOwn('missed_fork', list, false, new Map([['c:1', 3]])).on).toEqual([list[1], list[0]]);
  // every ending error is tagged endgame_technique: the lesson takes those with no tactical or positional pattern
  const ending = [mistake('t:1', ['hung_piece', 'endgame_technique'], 50), mistake('t:2', ['endgame_technique'], 20, WHITE[1]), mistake('t:3', ['endgame_technique', 'defence'], 10, WHITE[2])];
  expect(pickOwn('endgame_technique', ending, false)).toMatchObject({ on: [{ id: 't:2' }, { id: 't:3' }], off: [{ id: 't:1' }] });
  expect(pickOwn('hung_piece', ending, false).on).toMatchObject([{ id: 't:1' }]);
  expect(pickOwn('hung_piece', list, false)).toMatchObject({ on: [{ id: 'e:1' }], off: [{ id: 'c:1' }, { id: 'b:1' }] });
});

it('with no games, the whole lesson is theme puzzles: none twice, none met before, three of the mix on the pattern', async () => {
  await db.puzzleAttempts.add({ puzzleId: 'fork0', mode: 'rated', solved: true, timeMs: 1, at: at(1) });
  const l = await buildLesson('missed_fork', at(2), () => 0);
  const ids = [l.try!, ...l.guided, ...l.mixed].map(idOf).concat(l.example!.id, l.check!.id);
  expect(l.strong).toBe(false);
  expect(ids).toHaveLength(1 + 3 + 5 + 2);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).not.toContain('fork0');
  expect(l.mixed.filter((p) => p.on).map(idOf).every((id) => id.startsWith('fork'))).toBe(true);
  expect(l.mixed.filter((p) => !p.on).map(idOf).every((id) => id.startsWith('pin'))).toBe(true);
  expect(l.mixed.filter((p) => p.on)).toHaveLength(3);
});

it('your own positions come first, with the line that shows why the game move failed', async () => {
  await db.mistakes.bulkAdd([mistake('g1:10', ['missed_fork'], 40), mistake('g1:20', ['hung_piece'], 30, WHITE[1])]);
  await db.moves.bulkAdd([{ gameId: 'g1', ply: 10, bestLine: ['Re8#'] }, { gameId: 'g1', ply: 11, bestLine: ['Kf8', 'Re2'] }] as MoveRow[]);
  const l = await buildLesson('missed_fork', at(2), () => 0);
  expect(l.try).toMatchObject({ on: true, m: mistake('g1:10', ['missed_fork'], 40), solution: ['e1e8'], why: ['g1h1', 'Kf8', 'Re2'] });
  expect(l.guided.map(idOf).every((id) => id.startsWith('fork'))).toBe(true);
  expect(l.mixed.filter((p) => 'm' in p).map(idOf)).toEqual(['g1:20']);
  expect(await db.cards.count()).toBe(2); // each has its card, so its result can be saved
});

it('strong already: no try, no guided positions, the mix and the check', async () => {
  await db.opportunities.bulkAdd(games('missed_fork', 1, 12));
  expect((await buildLesson('missed_fork', at(2), () => 0)).strong).toBe(false); // in the games alone
  await db.puzzleAttempts.bulkAdd(Array.from({ length: 5 }, (_, i) => ({ puzzleId: `t${i}`, mode: 'theme', theme: 'fork', themes: ['fork'], solved: true, timeMs: 1, at: at(1) }) as AttemptRow));
  const l = await buildLesson('missed_fork', at(2), () => 0);
  expect(l).toMatchObject({ strong: true, guided: [] });
  expect(l.try).toBeUndefined();
  expect(l.example).toBeUndefined();
  expect(l.mixed).toHaveLength(5);
  expect(l.check).toBeDefined();
});

it('a new lesson draws on its own pattern: pins from pin puzzles, the mix from the others', async () => {
  await db.mistakes.bulkAdd([mistake('g1:10', ['missed_pin'], 40), mistake('g1:20', ['missed_fork'], 30, WHITE[1])]);
  const l = await buildLesson('missed_pin', at(2), () => 0);
  expect(idOf(l.try!)).toBe('g1:10');
  expect(l.guided.map(idOf).every((id) => id.startsWith('pin'))).toBe(true);
  expect(l.mixed.filter((p) => !p.on).map(idOf).sort()).toEqual(['fork0', 'g1:20']);
  expect(l.example!.id.startsWith('pin') && l.check!.id.startsWith('pin')).toBe(true);
});

it('the mix keeps its other patterns: a puzzle of another theme that is this pattern too is passed over', async () => {
  // 0.99 draws the last theme, back-rank mates, for the others: both are mates in two, so the mate lesson passes them over
  const l = await buildLesson('missed_mate', at(2), () => 0.99);
  expect(l.mixed.filter((p) => p.on).map(idOf).every((id) => id.startsWith('mateIn2'))).toBe(true);
  expect(l.mixed.filter((p) => p.on)).toHaveLength(3);
  expect(l.mixed.filter((p) => !p.on).map(idOf).every((id) => id.startsWith('pin'))).toBe(true);
  expect(l.mixed.filter((p) => !p.on)).toHaveLength(2);
});

it('marks the square the pattern points at on the first guided position', () => {
  const uncover = '4q1k1/5ppp/8/8/4N3/8/5PPP/4R1K1 w - - 0 1'; // the knight leaves e4 with check and the rook hits the queen
  expect(markOf('missed_fork', uncover, ['e4f6', 'g7f6', 'e1e8'])).toEqual({ square: 'f6', of: 'move' }); // where the first move lands
  expect(markOf('missed_discovered', uncover, ['e4f6', 'g7f6', 'e1e8'])).toEqual({ square: 'e8', of: 'hit' }); // the piece the uncovered line hits
  expect(markOf('missed_discovered', WHITE[0], ['e1e8'])).toEqual({ square: 'e8', of: 'move' }); // nothing uncovered: the move's own square
  const ladder = '6k1/8/R7/8/8/8/8/1R4K1 w - - 0 1'; // Rb7, then Ra8 mate
  expect(markOf('missed_mate', ladder, ['b1b7', 'g8h8', 'a6a8'])).toEqual({ square: 'a8', of: 'mate' }); // where the mate is given
  expect(markOf('back_rank', ladder, ['b1b7', 'g8h8', 'a6a8'])).toEqual({ square: 'a8', of: 'mate' });
  expect(markOf('missed_mate', ladder, ['b1b7'])).toEqual({ square: 'b7', of: 'move' }); // a line cut before the mate
  expect(markOf('back_rank', WHITE[0], ['e1e8'])).toEqual({ square: 'e8', of: 'move' }); // mate in one: the move is the mate
  expect(markOf('missed_pin', ladder, ['b1b7', 'g8h8', 'a6a8'])).toEqual({ square: 'b7', of: 'move' });
});

it('readyLesson: a lesson from your own games alone is offered once it has enough positions', async () => {
  expect(await readyLesson(undefined)).toBeUndefined();
  expect(await readyLesson('back_rank')).toBe('back_rank'); // puzzles fill it
  await db.mistakes.bulkAdd([mistake('a:1', ['wrong_trade'], 30, WHITE[0]), mistake('b:1', ['wrong_trade'], 30, WHITE[1]), mistake('c:1', ['wrong_trade'], 30, WHITE[0])]);
  expect(await readyLesson('wrong_trade')).toBeUndefined(); // a repeated position counts once
  await db.mistakes.add(mistake('d:1', ['wrong_trade'], 30, WHITE[2]));
  expect(await readyLesson('wrong_trade')).toBe('wrong_trade');
});

it('a kept lesson no longer fits once a label of one of its positions was corrected', async () => {
  await db.mistakes.bulkAdd([mistake('g1:10', ['missed_fork'], 40), mistake('g1:20', ['missed_pin'], 30, WHITE[1])]);
  const l = await buildLesson('missed_fork', at(2), () => 0);
  expect(await stillFits(l)).toBe(true);
  await db.mistakes.update('g1:20', { tags: ['hung_piece'] }); // among the mixed positions, on another pattern
  expect(await stillFits(l)).toBe(false);
  await db.mistakes.delete('g1:20'); // its game is gone: nothing says the lesson is wrong
  expect(await stillFits(l)).toBe(true);
});
