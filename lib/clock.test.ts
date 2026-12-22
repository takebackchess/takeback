import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { parseInitialMs, timeControlOf } from '@/lib/analysis/tags';
import { clockSplit, fast, spentMs } from '@/lib/clock';
import type { GameRow, MoveClass, MoveRow } from '@/lib/types';

const game = (id: string, timeControl?: string): GameRow => ({
  id, source: 'pgn', white: 'a', black: 'b', userColor: 'white', result: '*', timeControl, date: 0, pgn: '', importedAt: 0, analysis: 'done',
});
// [clockMs, cls, gap, winBefore] per ply from 1; odd plies are white's (the user's)
const moves = (gameId: string, rows: [number | undefined, MoveClass, number?, number?][]): MoveRow[] =>
  rows.map(([clockMs, cls, gap, winBefore], i) => ({
    gameId, ply: i + 1, fen: `rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR ${i % 2 ? 'b' : 'w'} KQkq - 0 1`, san: 'e4', uci: 'e2e4', bestUci: 'e2e4', clockMs, cls, gap, winBefore: winBefore ?? 50, winAfter: 50,
  }));

describe('clockSplit', () => {
  it('fast is under 3% of the clock you had, at least 2 s', () => {
    expect([fast(1999, 0), fast(2000, 0), fast(17_999, 600_000), fast(18_000, 600_000)]).toEqual([true, false, true, false]);
  });

  it('splits critical from routine; fast errors are fast for the clock you had; the first 11 plies are not routine', () => {
    const g = game('g', '180+2');
    const m = moves('g', [
      [175_000, 'blunder', 20], [170_000, 'blunder', 30], // white spent 180-175+2 = 7 s of 180: not fast (5.4 s), black's row ignored
      [176_000, 'mistake', 16], [160_000, 'good'], // 1 s: fast
      [168_000, 'good', 25], [150_000, 'good'], // 10 s
      [160_000, 'mistake'], [140_000, 'good'], // routine but book-early (ply 7): left out
      [150_000, 'good', 40, 95], [140_000, 'good'], // gap but game decided, ply 9: left out
      [140_000, 'good'], [140_000, 'good'], // ply 11: left out
      [72_000, 'mistake'], [140_000, 'good'], // routine: 70 s, an error but slow
      [70_000, 'good'], [140_000, 'good'], // 4 s
      [70_500, 'mistake'], // 1.5 s of 70 s: under the 2.1 s line, fast
    ]);
    // shuffled input order must not matter
    const s = clockSplit([g], [...m].reverse());
    expect(s.critical).toEqual({ moves: 3, totalMs: 18_000, errors: 2, fastErrors: 1 });
    expect(s.routine).toEqual({ moves: 3, totalMs: 75_500, errors: 2, fastErrors: 1 });
    expect(s.v).toBe(3);
  });

  it('skips daily games, games without clocks, unanalysed moves and other games', () => {
    const rows: [number | undefined, MoveClass][] = [[175_000, 'blunder'], [170_000, 'good']];
    const s = clockSplit(
      [game('daily', '1/259200'), game('none'), game('noclk', '180+0'), game('nocls', '180+0')],
      [...moves('daily', rows), ...moves('none', rows), ...moves('noclk', [[undefined, 'blunder']]),
        { ...moves('nocls', rows)[0], cls: undefined }, ...moves('other', rows)],
    );
    expect(s.critical.moves + s.routine.moves).toBe(0);
  });
});

it('reads "90+30" as minutes, and says nothing about a move on which the opponent gave time', () => {
  expect(['90+30', '30+1', '15+0', '180+2'].map((timeControl) => parseInitialMs(timeControlOf({ source: 'pgn', timeControl })))).toEqual([5_400_000, 30_000, 15_000, 180_000]);
  // only in a pasted PGN: Lichess's own 1+15 and 2+30 are one and two minutes
  expect(['60+15', '120+30'].map((timeControl) => parseInitialMs(timeControlOf({ source: 'lichess', timeControl })))).toEqual([60_000, 120_000]);
  const m = (ply: number, clockMs: number) => ({ gameId: 'g', ply, fen: '', san: 'a', uci: 'a', clockMs }) as MoveRow;
  const ms = [m(1, 178_000), m(2, 179_000), m(3, 191_000)];
  expect([0, 1, 2].map((i) => spentMs(ms, i, 180_000, 0, '180+0'))).toEqual([2000, 1000, undefined]);
});

it('a forced escape from check is neither critical nor routine', async () => {
  const { clockSplit } = await import('./clock');
  const check = 'rnbqkbnr/ppppp2p/5p2/6pQ/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 3';
  const g = { id: 'c', userColor: 'black', timeControl: '180+0', analysis: 'done', date: 0 } as GameRow;
  const moves = [
    { gameId: 'c', ply: 13, fen: check.replace(' b ', ' w '), san: 'Qh5', uci: 'd1h5', clockMs: 170_000 },
    { gameId: 'c', ply: 14, fen: check, san: 'Kf7', uci: 'e8f7', clockMs: 175_000, cls: 'best', gap: 40, winBefore: 50, winAfter: 50, bestUci: 'e8f7' },
    { gameId: 'c', ply: 15, fen: check.replace(' b ', ' w '), san: 'a3', uci: 'a2a3', clockMs: 165_000 },
    { gameId: 'c', ply: 16, fen: check, san: 'Kf7', uci: 'e8f7', clockMs: 170_000, cls: 'best', gap: 40, winBefore: 50, winAfter: 50, bestUci: 'e8f7' },
  ] as MoveRow[];
  const r = clockSplit([g], moves);
  expect(r.critical.moves).toBe(0);
  expect(r.routine.moves).toBe(0);
});

it('clockOf sums what games keep and works out older games once', async () => {
  const { db } = await import('@/lib/db');
  const { clockOf } = await import('./clock');
  await Promise.all([db.games.clear(), db.moves.clear()]);
  const kept = { id: 'k', userColor: 'white', timeControl: '180+0', analysis: 'done', date: 0, clock: { v: 3, critical: { moves: 1, totalMs: 5000, errors: 1, fastErrors: 1 }, routine: { moves: 2, totalMs: 40000, errors: 0, fastErrors: 0 },
    cells: { hardFast: { moves: 1, totalMs: 5000, errors: 1 }, hardSlow: { moves: 0, totalMs: 0, errors: 0 }, easyFast: { moves: 0, totalMs: 0, errors: 0 }, easySlow: { moves: 2, totalMs: 40000, errors: 0 } } } } as GameRow;
  const daily = { id: 'd', userColor: 'white', analysis: 'done', date: 0 } as GameRow;
  // totals kept under the old rules (no v) are worked out again
  const stale = { ...kept, id: 's', clock: { ...kept.clock!, v: undefined } } as GameRow;
  await db.games.bulkPut([kept, daily, stale]);
  const r = await clockOf([kept, daily, stale]);
  expect(r.critical).toEqual({ moves: 1, totalMs: 5000, errors: 1, fastErrors: 1 });
  expect(r.cells.easySlow).toEqual({ moves: 2, totalMs: 40000, errors: 0 });
  expect((await db.games.get('d'))?.clock).toBeNull();
  expect((await db.games.get('s'))?.clock).toMatchObject({ v: 3, critical: { moves: 0 } });
  // a FIDE game stored with no clock before its time control was readable gets one now
  const fide = { id: 'f', userColor: 'white', timeControl: '40/5400+30:1800+30', analysis: 'done', date: 0, clock: null } as GameRow;
  await db.games.put(fide);
  await clockOf([fide]);
  expect((await db.games.get('f'))?.clock).toMatchObject({ v: 3 });
});

describe('FIDE time controls', () => {
  const tc = '40/5400+30:1800+30';
  it('incrementMs and periodAt read the periods', async () => {
    const { incrementMs, periodAt } = await import('./clock');
    expect(incrementMs(tc)).toBe(30_000);
    expect(incrementMs('180+2')).toBe(2000);
    expect(incrementMs('1/259200')).toBe(0);
    expect(periodAt(tc, 39)).toEqual({ incMs: 30_000, bonusMs: 0 });
    expect(periodAt(tc, 40)).toEqual({ incMs: 30_000, bonusMs: 1_800_000 });
    expect(periodAt('40/7200:3600', 41)).toEqual({ incMs: 0, bonusMs: 0 });
  });
  it("move 40's added 30 minutes is not read as negative thinking, whichever move the recorder shows it on", async () => {
    const { spentMs } = await import('./clock');
    // white's moves 39, 40 and 41 are plies 77, 79 and 81; [ply, clock after the move]
    const at = (rows: [number, number][]) => rows.map(([ply, clockMs]) => ({ ply, clockMs }) as MoveRow);
    const s = (m: MoveRow[], i: number) => spentMs(m, i, 5_400_000, 30_000, tc);
    const onTime = at([[77, 100_000], [78, 0], [79, 1_920_000], [80, 0], [81, 1_900_000]]); // 100 - 10 + 30 + 1800 s
    expect([s(onTime, 2), s(onTime, 4)]).toEqual([10_000, 50_000]);
    const late = at([[77, 100_000], [78, 0], [79, 120_000], [80, 0], [81, 1_900_000]]); // the 1800 s shown after move 41
    expect([s(late, 2), s(late, 4)]).toEqual([10_000, 50_000]);
  });
});
