import { describe, expect, it } from 'vitest';
import { scoreSelf, isMine, startFrom } from './self';
import { TAGGED_STRONG } from '@/lib/analysis/tags';
import type { MoveRow } from '@/lib/types';

const mv = (ply: number, cls: MoveRow['cls']): MoveRow => ({ gameId: 'g', ply, fen: ply % 2 ? '- w' : '- b', san: 'e4', uci: 'e2e4', cls });

describe('scoreSelf', () => {
  const moves = [mv(1, 'best'), mv(2, 'blunder'), mv(3, 'mistake'), mv(4, 'good'), mv(5, 'inaccuracy'), mv(6, 'good'), mv(7, 'blunder'), mv(8, 'good'), mv(9, 'good')];

  it('scores only your own moves: found, missed, and fine moves marked as false alarms', () => {
    // White: marks 3 (mistake, found), 5 (inaccuracy, neutral), 9 (good, false alarm); misses 7. Ply 2 is the opponent's.
    expect(scoreSelf({ userColor: 'white' }, moves, [2, 3, 5, 9])).toEqual({ found: [3], missed: [7], wrong: [9] });
  });

  it("W4: at the strong level an inaccuracy is a target too", () => {
    expect(scoreSelf({ userColor: 'white' }, moves, [3], TAGGED_STRONG)).toEqual({ found: [3], missed: [5, 7], wrong: [] });
  });

  it('works for Black', () => {
    expect(scoreSelf({ userColor: 'black' }, moves, [4])).toEqual({ found: [], missed: [2], wrong: [4] });
  });

  it('isMine follows the colour', () => {
    expect(isMine({ userColor: 'white' }, mv(1, 'good'))).toBe(true);
    expect(isMine({ userColor: 'black' }, mv(1, 'good'))).toBe(false);
    // a game from a position with Black to move: its first move is Black's
    expect(isMine({ userColor: 'black' }, { fen: '4k3/8/8/8/8/8/8/4K3 b - - 0 1' })).toBe(true);
  });
});

describe('startFrom', () => {
  const saved = { marked: [1], at: 10 }, draft = { marked: [3], at: 20 };
  it('takes the draft only when it is newer than the saved review', () => {
    expect(startFrom(saved, draft)).toBe(draft);
    expect(startFrom(undefined, draft)).toBe(draft);
    expect(startFrom({ ...saved, at: 30 }, draft)?.at).toBe(30);
    expect(startFrom(saved, undefined)).toBe(saved);
  });
});
