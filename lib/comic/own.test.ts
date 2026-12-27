import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { ownMove } from './own';

describe('ownMove', () => {
  it('draws the move that was played, in red, from the player\'s side, and says nothing', () => {
    const p = ownMove({ fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 4 4', uci: 'f6h5' })!;
    expect(p).toMatchObject({ me: 'b', on: 'h5', ghost: 'f6', tone: 'red' });
    expect(new Chess(p.fen).get('h5')).toEqual({ type: 'n', color: 'b' });
    expect(p.cap ?? p.say ?? p.bang).toBeUndefined();
  });
  it('is nothing without a move, or with one that cannot be played', () => {
    expect(ownMove()).toBeUndefined();
    expect(ownMove({ fen: new Chess().fen(), uci: 'e2e5' })).toBeUndefined();
  });
});
