import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { gameStructure, structureStats, weakest } from './structures';
import type { GameRow, MoveRow } from '@/lib/types';

const IQP_W = 'r1bq1rk1/pp2bppp/2n1pn2/8/3P4/2NB1N2/PP3PPP/R1BQ1RK1 w - - 0 10';
const CARLSBAD = 'r1bq1rk1/pp1nbppp/2p2n2/3p2B1/3P4/2NBP3/PPQ2PPP/R3K1NR w KQ - 0 9';
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const mv = (ply: number, fen: string, cls?: MoveRow['cls']): MoveRow => ({ gameId: 'g', ply, fen: fen.replace(/ [wb] /, ply % 2 ? ' w ' : ' b '), san: 'a3', uci: 'a2a3', cls });
const span = (from: number, to: number, fen: string) => Array.from({ length: to - from + 1 }, (_, i) => mv(from + i, fen));

it('picks the structure that lasts longest in the middlegame, from your side', () => {
  const moves = [...span(1, 15, IQP_W), ...span(16, 23, IQP_W), ...span(24, 30, START)];
  expect(gameStructure({ userColor: 'white' }, moves)).toEqual({ kind: 'iqp', who: 'mine', mistakes: 0 });
  expect(gameStructure({ userColor: 'black' }, moves)?.who).toBe('theirs');
  // structures read by colour carry your colour
  expect(gameStructure({ userColor: 'black' }, span(16, 30, CARLSBAD))).toMatchObject({ kind: 'carlsbad', who: 'b' });
});

it('ignores the opening and passing moments, and counts only your mistakes and blunders', () => {
  expect(gameStructure({ userColor: 'white' }, [...span(1, 15, IQP_W), ...span(16, 20, IQP_W)])).toBeNull();
  const moves = [...span(16, 25, IQP_W), mv(27, START, 'blunder'), mv(28, START, 'mistake'), mv(29, START, 'inaccuracy'), mv(31, START, 'mistake')];
  expect(gameStructure({ userColor: 'white' }, moves)?.mistakes).toBe(2);
  expect(gameStructure({ userColor: 'black' }, moves)?.mistakes).toBe(1);
});

const game = (result: GameRow['result'], structure: GameRow['structure'], acc?: number) =>
  ({ id: String(Math.random()), userColor: 'white', result, structure, accuracy: acc === undefined ? undefined : { white: acc, black: 50 } }) as GameRow;

it('scores each structure and side, most played first', () => {
  const iqp = { kind: 'iqp', who: 'mine', mistakes: 1 } as const;
  const rows = structureStats([
    game('1-0', iqp, 80), game('1/2-1/2', { ...iqp, mistakes: 2 }, 70), game('0-1', { ...iqp, mistakes: 0 }),
    game('1-0', { kind: 'iqp', who: 'theirs', mistakes: 0 }, 90), game('*', iqp, 10), game('0-1', null, 10),
  ]);
  expect(rows).toEqual([
    { kind: 'iqp', who: 'mine', games: 3, score: 0.5, accuracy: 75, mistakes: 1 },
    { kind: 'iqp', who: 'theirs', games: 1, score: 1, accuracy: 90, mistakes: 0 },
  ]);
});

it('names the weakest structure only with five games or more', () => {
  const row = (kind: 'iqp' | 'carlsbad', games: number, score: number) => ({ kind, who: 'w' as const, games, score, mistakes: 0 });
  expect(weakest([row('iqp', 4, 0.1), row('carlsbad', 5, 0.4)])?.kind).toBe('carlsbad');
  expect(weakest([row('iqp', 4, 0.1)])).toBeUndefined();
});
