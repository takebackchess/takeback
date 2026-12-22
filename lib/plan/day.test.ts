import { describe, expect, it } from 'vitest';
import { DaySet } from './day';

describe('DaySet', () => {
  it('keeps its ids through the day and is empty after local midnight', () => {
    const s = new DaySet(), evening = new Date(2026, 11, 10, 23, 50).getTime();
    s.today(evening).add('a');
    expect([...s.today(evening + 5 * 60_000)]).toEqual(['a']);
    expect([...s.today(evening + 20 * 60_000)]).toEqual([]);
  });
});
