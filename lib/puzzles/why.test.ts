import { describe, expect, it } from 'vitest';
import { whyWrong } from './why';

describe('whyWrong', () => {
  it('names the mate the reply gives', () => {
    // 1. f3 e5 2. g4 Qh4#
    expect(whyWrong('rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2', 'g2g4', ['d8h4'])).toEqual({ k: 'mate' });
  });
  it('names the piece the reply takes, not an even trade', () => {
    const fen = '4k3/8/8/3p4/8/8/8/3QK3 w - - 0 1'; // the pawn is guarded only in the second position
    expect(whyWrong(fen.replace('8/8/3p4', '8/2p5/3p4'), 'd1d5', ['c6d5'])).toEqual({ k: 'takes', piece: 'q' });
    // knight takes knight, pawn takes back: nothing lost
    expect(whyWrong('4k3/8/2p5/3n4/8/2N5/8/4K3 w - - 0 1', 'c3d5', ['c6d5'])).toBeUndefined();
    expect(whyWrong('4k3/8/8/8/8/8/8/4K3 w - - 0 1', 'e1e5', ['e8e7'])).toBeUndefined(); // not a move at all
  });
  it('names the threat of mate', () => {
    // Black's queen comes to h3 beside the pawn on f3: ...Qg2# next
    expect(whyWrong('6k1/5ppp/7q/8/8/5p2/P4P1P/5RK1 w - - 0 1', 'a2a3', ['h6h3'])).toEqual({ k: 'threat' });
  });
  it('names the piece lost a move later', () => {
    // the knight forks king and rook, the king steps away, the rook falls
    expect(whyWrong('4k3/8/8/8/3n4/8/P7/R3K3 w - - 0 1', 'a2a3', ['d4c2', 'e1d2', 'c2a1'])).toEqual({ k: 'loses', piece: 'r' });
  });
  it('says nothing when counting cannot tell', () => {
    expect(whyWrong('4k3/8/8/8/3n4/8/P7/R3K3 w - - 0 1', 'a2a3', ['e8e7', 'e1d2', 'e7e6'])).toBeUndefined();
    expect(whyWrong('4k3/8/8/8/3n4/8/P7/R3K3 w - - 0 1', 'a2a3', [])).toBeUndefined();
  });
});

it('never calls a pawn that has just promoted your queen', () => {
  // 1. d8=Q Rxd8 2. Rxd8: a pawn for a rook
  expect(whyWrong('r6k/3P4/8/8/8/8/6PP/3R3K w - - 0 1', 'd7d8q', ['a8d8', 'd1d8'])).toBeUndefined();
  expect(whyWrong('r6k/3P4/8/8/8/8/6PP/7K w - - 0 1', 'd7d8q', ['h8h7', 'h2h3', 'a8d8'])).toBeUndefined();
});

it('a piece taken and not won back is the reason, not the pawn after it', () => {
  // the knight takes a pawn, the bishop takes the knight; the queen could take back but has to run
  const fen = '3qk3/8/2n5/3p4/2B5/8/5N2/3QK3 w - - 0 1';
  expect(whyWrong(fen, 'c4d5', ['d8d5', 'f2d3', 'd5g2'])).toEqual({ k: 'takes', piece: 'b' });
});
