import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { criticalMoments } from './critical';
import type { GameRow, MoveRow } from '@/lib/types';

const game = (id: string, date: number, userColor: 'white' | 'black' = 'white') =>
  ({ id, date, userColor, pgn: '', importedAt: 0, analysis: 'done', result: '*' }) as unknown as GameRow;
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const mv = (gameId: string, ply: number, fen: string, uci: string, extra: Partial<MoveRow> = {}): MoveRow =>
  ({ gameId, ply, fen, san: 'e4', uci, bestUci: 'e2e4', winBefore: 50, gap: 30, ...extra });

it('keeps open positions of the player with a big gap, missed ones first, then newest', () => {
  const games = [game('a', 1), game('b', 2)];
  const moves = [
    mv('a', 1, START, 'd2d4'), // missed, older game
    mv('b', 1, START, 'e2e4'), // found
    mv('b', 3, START, 'd2d4'), // missed, newer game
  ];
  expect(criticalMoments(games, moves).map((c) => [c.id, c.found])).toEqual([['b:3', false], ['a:1', false], ['b:1', true]]);
});

it('skips small gaps, decided games, the opponent\'s moves and missing gaps', () => {
  const games = [game('a', 1)];
  expect(criticalMoments(games, [
    mv('a', 1, START, 'e2e4', { gap: 14 }),
    mv('a', 3, START, 'e2e4', { winBefore: 95 }),
    mv('a', 5, START, 'e2e4', { winBefore: 5 }),
    mv('a', 2, AFTER_E4, 'e7e5', { bestUci: 'e7e5' }),
    mv('a', 7, START, 'e2e4', { gap: undefined }),
  ])).toEqual([]);
});

it('skips getting out of check and taking back a piece just taken', () => {
  const games = [game('a', 1, 'black')];
  const check = 'rnbqkbnr/ppppp1pp/8/5p1Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2';
  expect(criticalMoments(games, [mv('a', 4, check, 'g7g6', { bestUci: 'g7g6' })])).toEqual([]);
  const after = 'rnbqkb1r/pppppppp/8/8/3n4/2N5/PPPPPPPP/R1BQKBNR b KQkq - 0 3';
  const prev = mv('a', 5, START, 'e2d4', { san: 'Bxd4', gap: undefined });
  expect(criticalMoments(games, [prev, mv('a', 6, after, 'd4c2', { bestUci: 'e7e5' })]).map((c) => c.ply)).toEqual([6]);
  expect(criticalMoments(games, [prev, mv('a', 6, after, 'd4c2', { bestUci: 'b8d4' })])).toEqual([]);
});

it('loadCritical works out older games once, saves it on the game, and marks games without gaps for re-analysis', async () => {
  const { db } = await import('@/lib/db');
  const { loadCritical, rescanRecent } = await import('./critical');
  await Promise.all([db.games.clear(), db.moves.clear(), db.puzzleAttempts.clear()]);
  await db.games.bulkPut([{ ...game('a', 2), analysis: 'done' }, { ...game('b', 1), analysis: 'done' }] as GameRow[]);
  await db.moves.bulkPut([mv('a', 1, START, 'd2d4'), mv('b', 1, START, 'd2d4', { gap: undefined })]);
  const r = await loadCritical();
  expect(r.list.map((c) => c.id)).toEqual(['a:1']);
  expect([r.scanned, r.analysed]).toEqual([1, 2]);
  expect((await db.games.get('a'))?.critical).toHaveLength(1);
  expect((await db.games.get('b'))?.critical).toBeNull();
  expect(await rescanRecent()).toBe(1);
  expect((await db.games.get('b'))?.analysis).toBe('pending');
});
