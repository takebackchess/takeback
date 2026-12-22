import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { PLIES, sq } from './backgroundGame';

const SAN = 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5 Nb3 Be6 f3 Be7 Qd2 O-O O-O-O Nbd7 g4 b5 g5 b4 Ne2 Ne8 h4 a5 Kb1 a4 Nbc1 Qa5 Ng3 Rc8 h5 Nc7 g6 Nb5'.split(' ');

describe('background game', () => {
  it('is 38 legal plies that match the precomputed boards', () => {
    expect(PLIES).toHaveLength(38);
    const chess = new Chess();
    SAN.forEach((san, i) => {
      const m = chess.move(san); // throws on an illegal move
      expect([PLIES[i].from, PLIES[i].to]).toEqual([sq(m.from), sq(m.to)]);
      const want = chess.board().flat().map((p) => (p ? p.color + p.type.toUpperCase() : null));
      expect(PLIES[i].board).toEqual(want);
    });
  });
});
