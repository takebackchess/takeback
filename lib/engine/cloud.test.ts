import { describe, expect, it } from 'vitest';
import { fixCastling, parseCloud } from './cloud';

const ITALIAN = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';

describe('cloud eval', () => {
  it('turns king-takes-rook castling into standard UCI, but not a rook move', () => {
    expect(fixCastling(ITALIAN, ['e1h1', 'g8f6'])).toEqual(['e1g1', 'g8f6']);
    expect(fixCastling('4k3/8/8/8/8/8/8/1K2R3 w - - 0 1', ['e1h1'])).toEqual(['e1h1']);
  });

  it('stops a line at an illegal move', () => {
    expect(fixCastling(ITALIAN, ['d2d4', 'a1a8', 'e5d4'])).toEqual(['d2d4']);
  });

  it('parses a stored evaluation and rejects junk', () => {
    expect(parseCloud(ITALIAN, { depth: 40, knodes: 9, pvs: [{ moves: 'e1h1 g8f6', cp: 31 }, { moves: 'c2c3 g8f6', mate: -3 }, { moves: '<b>', cp: 1 }] })).toEqual({
      depth: 40,
      lines: [{ score: { cp: 31 }, pv: ['e1g1', 'g8f6'] }, { score: { mate: -3 }, pv: ['c2c3', 'g8f6'] }],
    });
    expect(parseCloud(ITALIAN, { error: 'No cloud evaluation available for that position' })).toBeNull();
    expect(parseCloud(ITALIAN, { depth: 'x', pvs: [] })).toBeNull();
    expect(parseCloud(ITALIAN, null)).toBeNull();
  });
});
