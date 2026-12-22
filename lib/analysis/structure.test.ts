import { expect, it } from 'vitest';
import { structures, type Kind } from './structure';

const kinds = (fen: string, me: 'w' | 'b' = 'w') => structures(fen, me).map((s) => `${s.kind}:${s.who}`);
const only = (fen: string, k: Kind, me: 'w' | 'b' = 'w') => structures(fen, me).filter((s) => s.kind === k);

it('finds an isolated queen pawn and says whose it is', () => {
  const fen = 'r1bq1rk1/pp2bppp/2n1pn2/8/3P4/2NB1N2/PP3PPP/R1BQ1RK1 w - - 0 10';
  expect(kinds(fen)).toContain('iqp:mine');
  expect(kinds(fen, 'b')).toContain('iqp:theirs');
});

it('finds the Carlsbad structure, read by colour', () => {
  const fen = 'r1bq1rk1/pp1nbppp/2p2n2/3p2B1/3P4/2NBP3/PPQ2PPP/R3K1NR w KQ - 0 9';
  expect(kinds(fen)).toContain('carlsbad:w');
  expect(kinds(fen, 'b')).toContain('carlsbad:b');
});

it('finds the French and King\'s Indian pawn chains', () => {
  expect(kinds('rnbqkbnr/pp3ppp/4p3/2ppP3/3P4/8/PPP2PPP/RNBQKBNR w KQkq - 0 4')).toContain('french:w');
  expect(kinds('rnbq1rk1/ppp1npbp/3p2p1/3Pp3/2P1P3/2N2N2/PP2BPPP/R1BQK2R w KQ - 0 8')).toContain('kid:w');
});

it('finds a passed pawn, doubled pawns, the bishop pair and opposite-side castling', () => {
  expect(only('8/5k2/8/3P4/8/8/5K2/8 w - - 0 1', 'passed')).toEqual([{ kind: 'passed', who: 'mine', square: 'd5' }]);
  expect(kinds('4k3/8/8/8/8/2P5/2P5/4K3 w - - 0 1')).toContain('doubled:mine');
  expect(kinds('rn1qk2r/ppp2ppp/3p1n2/4p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 1')).toContain('bishop_pair:mine');
  expect(kinds('2kr3r/ppp2ppp/8/8/8/8/PPP2PPP/R4RK1 w - - 0 1').some((k) => k.startsWith('opposite_castling'))).toBe(false); // no queens
  expect(kinds('2kr3r/pppq1ppp/8/8/8/8/PPPQ1PPP/R4RK1 w - - 0 1')).toContain('opposite_castling:w');
});

it('says nothing special about the starting position', () => {
  expect(kinds('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')).toEqual([]);
});
