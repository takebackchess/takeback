import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { setFlag } from '@/lib/settings';
import { budgetMs, clockPositions, clockProgress, loadClock } from './clockDrill';
import type { AttemptRow, GameRow, MoveClass, MoveRow } from '@/lib/types';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
const game = (id: string, timeControl?: string, extra: Partial<GameRow> = {}): GameRow => ({
  id, source: 'pgn', white: 'a', black: 'b', userColor: 'white', result: '*', timeControl, speed: 'blitz', date: 0, pgn: '', importedAt: 0, analysis: 'done', ...extra,
});
type Over = Partial<Pick<MoveRow, 'bestUci' | 'winBefore' | 'uci'>> & { cls?: MoveClass };
/** White's think times in seconds, one per white move from ply 1; black always spends 1 s. 60+0 clock. */
function moves(gameId: string, spends: number[], over: Record<number, Over> = {}, initial = 60): MoveRow[] {
  const clock = { w: initial * 1000, b: initial * 1000 };
  return spends.flatMap((s, k) => [2 * k + 1, 2 * k + 2].map((ply) => {
    const white = ply % 2 === 1;
    clock[white ? 'w' : 'b'] -= white ? s * 1000 : 1000;
    return { gameId, ply, fen: `${START} ${white ? 'w' : 'b'} KQkq - 0 1`, san: 'e4', uci: 'e2e4', bestUci: 'e2e4', winBefore: 50, winAfter: 50,
      cls: 'good' as MoveClass, clockMs: clock[white ? 'w' : 'b'], ...over[ply] };
  }));
}
// plies 1–11 book (1 s), 13: 2 s, 15: 20 s (the long think), then 2 s each until time trouble at the end
const SPENDS = [1, 1, 1, 1, 1, 1, 2, 20, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 5, 2, 1, 1];

describe('budgetMs', () => {
  it('is base / 40 plus the increment, clamped to 5–60 s', () => {
    expect(['180+0', '300+3', '600+0', '900+10', '5400+30', '60+0', '15+0'].map(budgetMs)).toEqual([5000, 10_500, 15_000, 32_500, 60_000, 5000, 5000]);
  });
  it('has none without a starting clock', () => {
    expect([undefined, '-', '1/259200'].map(budgetMs)).toEqual([undefined, undefined, undefined]);
  });
});

describe('clockPositions', () => {
  it('picks the longest thinks and the time-trouble moves where a good move existed; errors first', () => {
    // ply 37 (5 s) is the second longest think; plies 41 and 43 start under 6 s on the clock
    const m = moves('g', SPENDS, { 15: { uci: 'd2d4', cls: 'blunder' }, 37: { winBefore: 5 }, 43: { bestUci: undefined } });
    const got = clockPositions([game('g', '60+0')], [...m].reverse());
    // 37 was already lost, 43 has no best move; black's moves and the book never count
    expect(got.map((p) => [p.ply, p.wrong, p.lowClock, p.spentMs, p.budgetMs])).toEqual([[15, true, false, 20_000, 5000], [41, false, true, 1000, 5000]]);
    expect(got[0]).toMatchObject({ id: 'g:15', gameId: 'g', bestUci: 'e2e4' });
  });

  it('leaves out positions already won, where almost any move holds', () => {
    const at = (winBefore: number) => clockPositions([game('g', '60+0')], moves('g', SPENDS, { 15: { winBefore } })).some((p) => p.ply === 15);
    expect([at(90), at(91)]).toEqual([true, false]);
  });

  it('a game of quick moves has no long think; skips solved ids, daily games and moves of games not given', () => {
    const quick = moves('q', Array(22).fill(1), {}, 600); // 10 min: never in time trouble, nothing over 2 s
    expect(clockPositions([game('q', '600+0')], quick)).toEqual([]);
    const m = moves('g', SPENDS);
    expect(clockPositions([game('g', '60+0')], m, new Set(['g:15', 'g:41'])).map((p) => p.ply)).toEqual([37, 43]);
    expect(clockPositions([game('g', '1/259200')], m)).toEqual([]);
    expect(clockPositions([game('other', '60+0')], m)).toEqual([]);
  });

  it('skips forced moves: getting out of check', () => {
    const m = moves('g', SPENDS);
    m[14] = { ...m[14], fen: '4k3/8/8/8/8/8/4r3/4K3 w - - 0 1' }; // ply 15, in check
    expect(clockPositions([game('g', '60+0')], m).map((p) => p.ply)).not.toContain(15);
  });
});

describe('clockProgress', () => {
  const NOW = 100 * 864e5;
  const att = (days: number, solved: boolean, timeMs: number, mode: AttemptRow['mode'] = 'clock'): AttemptRow =>
    ({ puzzleId: 'x', mode, solved, timeMs, budgetMs: 10_000, at: NOW - days * 864e5 });
  it('compares the last 7 days with before: solved % and mean share of the budget used', () => {
    const r = clockProgress([att(1, true, 5000), att(2, false, 10_000), att(10, true, 2000), att(1, true, 1, 'rated')], NOW);
    expect(r).toEqual({ recent: { n: 2, solvedPct: 50, usedPct: 75 }, before: { n: 1, solvedPct: 100, usedPct: 20 } });
    expect(clockProgress([], NOW).recent).toEqual({ n: 0, solvedPct: 0, usedPct: 0 });
  });
});

describe('loadClock', () => {
  beforeEach(async () => { await Promise.all([db.games, db.moves, db.settings, db.puzzleAttempts].map((t) => t.clear())); });

  it('leaves out held-back games, speeds left out of stats and positions solved in the last 30 days', async () => {
    const now = Date.now();
    await db.games.bulkAdd([
      game('a', '60+0'),
      game('bullet', '60+0', { speed: 'bullet' }), // bullet is out of stats by default
      game('held', '60+0', { importedAt: now + 1000 }),
    ]);
    await db.moves.bulkAdd([...moves('a', SPENDS), ...moves('bullet', SPENDS), ...moves('held', SPENDS)]);
    await setFlag('selfReview', true);
    await db.puzzleAttempts.bulkAdd([
      { puzzleId: 'a:15', mode: 'clock', solved: true, timeMs: 3000, budgetMs: 5000, at: now - 864e5 },
      { puzzleId: 'a:41', mode: 'clock', solved: false, timeMs: 5000, budgetMs: 5000, at: now - 864e5 }, // missed: asked again
      { puzzleId: 'a:43', mode: 'clock', solved: true, timeMs: 3000, budgetMs: 5000, at: now - 40 * 864e5 }, // long ago
    ]);
    const { list, attempts } = await loadClock(now);
    expect(list.map((p) => p.id).sort()).toEqual(['a:37', 'a:41', 'a:43']);
    expect(attempts).toHaveLength(3);
  });
});
