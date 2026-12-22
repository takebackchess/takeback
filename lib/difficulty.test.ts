import { expect, it } from 'vitest';
import { clockSplit } from '@/lib/clock';
import { timeTable } from '@/lib/difficulty';
import type { GameRow, MoveClass, MoveRow } from '@/lib/types';

const game = { id: 'g', source: 'pgn', white: 'a', black: 'b', userColor: 'white', result: '*', timeControl: '600+0', date: 0, pgn: '', importedAt: 0, analysis: 'done' } as GameRow;
// white's moves from ply 13 (past the book), each `secs` after the one before; black's rows carry no verdict
function moves(rows: [secs: number, cls: MoveClass, gap?: number, winBefore?: number][]): MoveRow[] {
  let clock = 600_000;
  return rows.flatMap(([secs, cls, gap, winBefore], i) => {
    clock -= secs * 1000;
    const base = { gameId: 'g', san: 'e4', uci: 'e2e4', bestUci: 'a1a2', winAfter: 50 };
    return [
      { ...base, ply: 13 + 2 * i, fen: '8/8/8/8/8/8/8/K6k w - - 0 1', clockMs: clock, cls, gap, winBefore: winBefore ?? 50 },
      { ...base, ply: 14 + 2 * i, fen: '8/8/8/8/8/8/8/K6k b - - 0 1', clockMs: 600_000 },
    ];
  });
}
const many = <T,>(n: number, row: T) => Array.from({ length: n }, () => row);

it('puts each move in one of four cells: hard or easy by the gap to the second-best move, fast or not for the clock', () => {
  const { cells } = clockSplit([game], moves([
    [1, 'blunder', 30], // hard (one move 30 win % ahead), 1 s of 600: fast
    [40, 'good', 15], // hard, 40 s: not fast
    [1, 'good', 2], // easy (the second-best move was as good), fast
    [50, 'mistake', 9.9], // easy, not fast, and still an error
    [60, 'good', 12], // between easy and hard: in neither
    [60, 'good'], // no second line stored: in neither
    [60, 'good', 2, 95], [60, 'good', 40, 5], // the game was decided: in neither
  ]));
  expect(cells).toEqual({
    hardFast: { moves: 1, totalMs: 1000, errors: 1 }, hardSlow: { moves: 1, totalMs: 40_000, errors: 0 },
    easyFast: { moves: 1, totalMs: 1000, errors: 0 }, easySlow: { moves: 1, totalMs: 50_000, errors: 1 },
  });
});

it('gives a rate and a range from 20 moves, and nothing from fewer', () => {
  const t = timeTable(clockSplit([game], moves([
    ...many<[number, MoveClass, number]>(5, [1, 'blunder', 30]), ...many<[number, MoveClass, number]>(15, [1, 'good', 30]), // 20 hard, fast: 5 errors
    ...many<[number, MoveClass, number]>(19, [1, 'blunder', 2]), // 19 easy, fast: one short
  ])).cells);
  expect(t.hardFast.rate).toBe(0.25);
  expect(t.hardFast.range![0]).toBeGreaterThan(0.1);
  expect(t.hardFast.range![1]).toBeLessThan(0.45);
  expect(t.easyFast).toEqual({ moves: 19, totalMs: 19_000, errors: 19 });
  expect(t.hardSlow.rate).toBeUndefined();
});

it('the two findings: hard positions played fast, and the clock that went into easy ones', () => {
  const t = timeTable(clockSplit([game], moves([
    ...many<[number, MoveClass, number]>(20, [1, 'good', 30]), ...many<[number, MoveClass, number]>(5, [20, 'good', 30]), // hard: 20 fast (20 s), 5 slow (100 s)
    ...many<[number, MoveClass, number]>(20, [19, 'good', 2]), // easy, slow: 380 s
  ])).cells);
  expect(t.rushed).toBe(0.8);
  expect(t.lingered).toBe(0.76);
  // under 20 moves in the cell a finding is not made
  const few = timeTable(clockSplit([game], moves(many<[number, MoveClass, number]>(19, [1, 'good', 30]))).cells);
  expect(few.rushed).toBeUndefined();
  expect(few.lingered).toBeUndefined();
});
