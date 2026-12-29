import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ACCURACY_V, classify, gameAccuracy, moveAccuracy, moverWinPct, winPct, type Score } from './classify';

describe('winPct', () => {
  it('maps cp and mate to white win%', () => {
    expect(winPct({ cp: 0 })).toBe(50);
    expect(winPct({ cp: 100 })).toBeCloseTo(59.1, 1);
    expect(winPct({ mate: 3 })).toBe(100);
    expect(winPct({ mate: -2 })).toBe(0);
  });
  it('flips for black', () => {
    expect(moverWinPct({ cp: 100 }, 'b')).toBeCloseTo(40.9, 1);
    expect(moverWinPct({ cp: 100 }, 'w')).toBeCloseTo(59.1, 1);
  });
});

describe('classify', () => {
  it('classifies by mover win% drop', () => {
    expect(classify(60, 49, 'e2e4', 'd2d4')).toBe('inaccuracy');
    expect(classify(60, 39, 'e2e4', 'd2d4')).toBe('mistake');
    expect(classify(60, 29, 'e2e4', 'd2d4')).toBe('blunder');
    expect(classify(95, 65, 'a', 'b')).toBe('missedWin');
    expect(classify(60, 20, 'e2e4', 'e2e4')).toBe('best');
    expect(classify(60, 55, 'a', 'b')).toBe('good');
  });
  it('best beats missedWin', () => {
    expect(classify(95, 65, 'e2e4', 'e2e4')).toBe('best');
  });
  it('thresholds are inclusive at the boundary', () => {
    expect(classify(60, 50, 'a', 'b')).toBe('inaccuracy');
    expect(classify(60, 40, 'a', 'b')).toBe('mistake');
    expect(classify(60, 30, 'a', 'b')).toBe('blunder');
    expect(classify(60, 50.01, 'a', 'b')).toBe('good');
    expect(classify(90, 69.9, 'a', 'b')).toBe('missedWin');
    expect(classify(90, 70, 'a', 'b')).toBe('mistake');
  });
});

describe('accuracy', () => {
  it('moveAccuracy', () => {
    expect(moveAccuracy(50, 50)).toBeGreaterThanOrEqual(99.9);
    expect(moveAccuracy(60, 70)).toBe(moveAccuracy(60, 60));
  });
  it('gameAccuracy is NaN-free', () => {
    expect(gameAccuracy([])).toEqual({ white: 100, black: 100, v: ACCURACY_V });
    const g = gameAccuracy([{ mover: 'w', before: 50, after: 50 }]);
    expect(g.white).toBeGreaterThanOrEqual(99.9);
    expect(g.black).toBe(100);
  });
  // 416: a lost game with blunders read 85, because every move in a lost position counts as a good one
  it('blunders are not washed out by the easy moves of a lost position', () => {
    const wins = [50, 50, 50, 15, 15, 40, 40, 5, ...Array(32).fill(2)]; // White's view after each half-move: two blunders by White
    const g = gameAccuracy(wins.map((w, i) => {
      const before = i ? wins[i - 1] : 50;
      return i % 2 ? { mover: 'w' as const, before, after: w } : { mover: 'b' as const, before: 100 - before, after: 100 - w };
    }));
    expect(g.white).toBeLessThan(75);
  });
  it('comes within 3 points of the number Lichess gives the same game', () => {
    const g = readFileSync('e2e/fixtures/lichess-games.ndjson', 'utf8').trim().split('\n').map((l) => JSON.parse(l)).find((x) => x.id === 'HqjDTU4A');
    const evals: Score[] = [{ cp: 15 }, ...g.analysis.map((e: { eval?: number; mate?: number }) => (e.mate === undefined ? { cp: e.eval } : { mate: e.mate }))];
    const a = gameAccuracy(evals.slice(1).map((e, i) => {
      const mover = i % 2 ? 'b' as const : 'w' as const;
      return { mover, before: moverWinPct(evals[i], mover), after: moverWinPct(e, mover) };
    }));
    expect(Math.abs(a.white - 84)).toBeLessThan(3); // Lichess, 2026-12-28: 84 and 79
    expect(Math.abs(a.black - 79)).toBeLessThan(3);
  });
});
