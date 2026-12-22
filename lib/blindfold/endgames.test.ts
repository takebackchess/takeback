import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { mulberry32 } from '@/lib/bot/levels';
import { makeEndgame } from './endgames';

describe('makeEndgame', () => {
  it.each(['KQ', 'KR'] as const)('%s positions are valid', (kind) => {
    for (let seed = 1; seed <= 50; seed++) {
      const fen = makeEndgame(kind, mulberry32(seed));
      const c = new Chess(fen);
      expect(fen.endsWith(' w - - 0 1')).toBe(true);
      expect(c.isGameOver()).toBe(false);
      expect(new Chess(fen.replace(' w ', ' b ')).isCheck()).toBe(false);
      const [wk] = c.findPiece({ type: 'k', color: 'w' });
      const [bk] = c.findPiece({ type: 'k', color: 'b' });
      expect(Math.max(Math.abs(wk.charCodeAt(0) - bk.charCodeAt(0)), Math.abs(+wk[1] - +bk[1]))).toBeGreaterThanOrEqual(3);
      const extra = c.board().flat().filter((p) => p && p.type !== 'k');
      expect(extra.map((p) => p!.type + p!.color)).toEqual([(kind === 'KQ' ? 'q' : 'r') + 'w']);
    }
  });
});
