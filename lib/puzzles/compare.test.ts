import { describe, expect, it } from 'vitest';
import type { MistakeRow, MoveRow } from '@/lib/types';
import { pickPairs, withEvals } from './compare';

const FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const m = (id: string, x: Partial<MistakeRow> = {}): MistakeRow =>
  ({ id, gameId: id.split(':')[0], ply: 10, fen: FEN, playedUci: 'a2a3', bestUci: 'e2e4', tags: [], winDrop: 20, phase: 'opening', cls: 'mistake', ...x });

describe('pickPairs', () => {
  it('skips held-back games, recent ones, and mistakes without a different legal best move', () => {
    const list = [m('a:1'), m('held:1'), m('b:1'), m('c:1', { bestUci: undefined }), m('d:1', { bestUci: 'a2a3' }), m('e:1', { bestUci: 'e2e5' })];
    const ids = pickPairs(list, new Set(['held']), new Set(['b:1'])).map((p) => p.id);
    expect(ids).toEqual(['a:1']);
  });
  it('gives both moves as SAN, in an order the random source picks, at most n', () => {
    const list = [m('a:1'), m('b:1'), m('c:1')];
    const low = pickPairs(list, new Set(), new Set(), 2, () => 0.1);
    expect(low).toHaveLength(2);
    expect(low[0]).toMatchObject({ played: { uci: 'a2a3', san: 'a3' }, best: { uci: 'e2e4', san: 'e4' }, bestFirst: true });
    expect(pickPairs(list, new Set(), new Set(), 1, () => 0.9)[0].bestFirst).toBe(false);
  });
});

describe('withEvals', () => {
  it('takes the played move from its own row and the best from the position the move before left', () => {
    const [p] = pickPairs([m('a:1')], new Set(), new Set());
    const row = { score: { cp: -150 }, winBefore: 55, winAfter: 30 } as MoveRow;
    const prev = { score: { cp: 40 } } as MoveRow;
    expect(withEvals(p, row, prev)).toMatchObject({ playedScore: { cp: -150 }, bestScore: { cp: 40 }, playedWin: 30, bestWin: 55 });
    expect(withEvals(p).bestScore).toBeUndefined();
  });
});
