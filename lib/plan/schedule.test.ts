import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { gaps, inUnit } from './schedule';

const days = (a: boolean[]) => gaps(a).map((g) => g.days);

describe('gaps', () => {
  it('grow with every right answer, each to where nine in ten would still know it', () => {
    const d = days([true, true, true, true, true]);
    expect(d[0]).toBeLessThan(1); // once more the same day
    for (let i = 1; i < d.length; i++) expect(d[i]).toBeGreaterThan(d[i - 1] * 2);
    for (const g of gaps([true, true, true, true]).slice(1)) {
      expect(g.recall[0]).toBe(1);
      expect(g.recall.at(-1)).toBeCloseTo(0.9, 1);
    }
  });
  it('start small again after a miss, and grow more slowly than the first time', () => {
    const missed = days([true, true, true, false, true, true, true]), right = days([true, true, true]);
    expect(missed[3]).toBeLessThan(1);
    expect(missed[5]).toBeLessThan(right[2]); // both the second wait of whole days
    expect(missed[6]).toBeGreaterThan(missed[5]);
  });
});

it('names a wait in the unit people say it in', () => {
  expect([1 / 144, 2, 11, 46, 163].map(inUnit)).toEqual([[10, 'minute'], [2, 'day'], [11, 'day'], [7, 'week'], [5, 'month']]);
});
