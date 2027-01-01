import { expect, it } from 'vitest';
import { calmPlies } from './calm';

it('stops at the mistakes that cost something, and at inaccuracies only when there is nothing worse', () => {
  expect(calmPlies([{ ply: 3, cls: 'inaccuracy' }, { ply: 9, cls: 'blunder' }, { ply: 15, cls: 'missedWin' }])).toEqual([9, 15]);
  expect(calmPlies([{ ply: 3, cls: 'inaccuracy' }])).toEqual([3]);
  expect(calmPlies([])).toEqual([]);
});
