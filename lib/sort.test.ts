import { expect, it } from 'vitest';
import { sortRows } from './sort';

it('sorts both ways, keeps ties in order and puts rows without a value last', () => {
  const rows = [{ k: 'a', v: 2 }, { k: 'b', v: undefined }, { k: 'c', v: 5 }, { k: 'd', v: 2 }];
  const keys = (dir: 'asc' | 'desc') => sortRows(rows, (r) => r.v, dir).map((r) => r.k).join('');
  expect(keys('desc')).toBe('cadb');
  expect(keys('asc')).toBe('adcb');
  expect(sortRows(['ß', 'b', 'a'], (x) => x, 'asc')[0]).toBe('a');
});
