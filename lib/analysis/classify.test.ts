import { describe, expect, it } from 'vitest';
import { classify, gameAccuracy, moveAccuracy, moverWinPct, winPct } from './classify';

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
    expect(gameAccuracy([])).toEqual({ white: 100, black: 100 });
    const g = gameAccuracy([{ mover: 'w', before: 50, after: 50 }]);
    expect(g.white).toBeGreaterThanOrEqual(99.9);
    expect(g.black).toBe(100);
  });
  it('gameAccuracy averages each colour separately', () => {
    const g = gameAccuracy([
      { mover: 'w', before: 50, after: 50 },
      { mover: 'b', before: 50, after: 30 },
      { mover: 'w', before: 60, after: 50 },
      { mover: 'b', before: 50, after: 40 },
    ]);
    expect(g.white).toBeCloseTo((moveAccuracy(50, 50) + moveAccuracy(60, 50)) / 2, 6);
    expect(g.black).toBeCloseTo((moveAccuracy(50, 30) + moveAccuracy(50, 40)) / 2, 6);
    expect(g.white).toBeGreaterThan(g.black);
  });
});
