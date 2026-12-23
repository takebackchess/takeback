import { Chess } from 'chess.js';

// The home page's first screen: an invented game (an old opening trap, nobody's game) in which White grabs a pawn after
// four seconds and is mated three moves later. The moves run back and the visitor finds the better one.
// Judged by Stockfish 19, depth 18: 4.Nxd4 and 4.O-O +1.2, the quiet moves +0.4 to +0.9, 4.Nxe5 −0.6 at best.
export const SANS = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nd4', 'Nxe5', 'Qg5', 'Nxf7', 'Qxg2', 'Rf1', 'Qxe4+', 'Be2', 'Nf3#'];
export const TURN = 6; // half-moves played when White goes wrong
export const TIMES = ['0:01', '0:02', '0:03', '0:04']; // White's, per move up to the mistake
export const STRONG = ['Nxd4', 'O-O'];
export const SAFE = ['Nc3', 'd3', 'a4', 'c3'];

const c = new Chess();
/** The position after n half-moves, and the move that led to it. */
export const STORY: { fen: string; last?: [string, string] }[] = [{ fen: c.fen() }, ...SANS.map((s) => {
  const m = c.move(s);
  return { fen: m.after, last: [m.from, m.to] as [string, string] };
})];
