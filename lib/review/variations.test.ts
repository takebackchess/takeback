import { expect, it } from 'vitest';
import { variationTree, type VarLine } from './variations';

const line = (id: string, from: number, ucis: string[]): VarLine => ({ id, from, moves: ucis.map((u) => ({ san: u, uci: u, fen: '' })) });

it('merges lines that share their first moves and keeps the rest as branches', () => {
  const t = variationTree([line('a', 0, ['e2e4', 'e7e5']), line('b', 0, ['e2e4', 'c7c5']), line('c', 0, ['d2d4']), line('d', 4, ['g1f3'])], 0);
  expect(t.map((n) => n.uci)).toEqual(['e2e4', 'd2d4']);
  expect(t[0].ids).toEqual(['a', 'b']);
  expect(t[0].children.map((n) => [n.uci, n.ply, n.depth, n.ids])).toEqual([['e7e5', 2, 2, ['a']], ['c7c5', 2, 2, ['b']]]);
  expect(variationTree([line('d', 4, ['g1f3'])], 4)[0]).toMatchObject({ ply: 5, depth: 1 });
});
