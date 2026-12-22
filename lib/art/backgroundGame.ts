import type { PieceCode } from './pieces';

// The home background's game (an unnamed Sicilian, English Attack): 1.e4 c5 2.Nf3 d6 3.d4 cxd4 4.Nxd4 Nf6
// 5.Nc3 a6 6.Be3 e5 7.Nb3 Be6 8.f3 Be7 9.Qd2 O-O 10.O-O-O Nbd7 11.g4 b5 12.g5 b4 13.Ne2 Ne8 14.h4 a5
// 15.Kb1 a4 16.Nbc1 Qa5 17.Ng3 Rc8 18.h5 Nc7 19.g6 Nb5. Kept as from-to pairs so the page needs no chess
// library; backgroundGame.test.ts replays the SAN with chess.js and checks every ply matches.
const UCI = 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6 c1e3 e7e5 d4b3 c8e6 f2f3 f8e7 d1d2 e8g8 e1c1 b8d7 g2g4 b7b5 g4g5 b5b4 c3e2 f6e8 h2h4 a6a5 c1b1 a5a4 b3c1 d8a5 e2g3 a8c8 h4h5 e8c7 g5g6 c7b5';
const START = 'rnbqkbnrpppppppp' + ' '.repeat(32) + 'PPPPPPPPRNBQKBNR';

/** Squares are 0..63 from a8 (0) to h1 (63), row by row. */
export const sq = (name: string) => (8 - Number(name[1])) * 8 + name.charCodeAt(0) - 97;
const code = (ch: string) => ((ch === ch.toUpperCase() ? 'w' : 'b') + ch.toUpperCase()) as PieceCode;

export type Board = (PieceCode | null)[];
/** A ply: the board after it, the move's from/to, and every piece that slid (the rook too, on castling). */
export type Ply = { board: Board; from: number; to: number; slides: [number, number][] };

export const START_BOARD: Board = [...START].map((c) => (c === ' ' ? null : code(c)));

export const PLIES: Ply[] = (() => {
  let board = START_BOARD;
  return UCI.split(' ').map((m) => {
    const from = sq(m.slice(0, 2)), to = sq(m.slice(2));
    const slides: [number, number][] = [[from, to]];
    const piece = board[from];
    if (piece?.[1] === 'K' && Math.abs(to - from) === 2) slides.push(to > from ? [from + 3, from + 1] : [from - 4, from - 1]);
    const next = [...board];
    for (const [a] of slides) next[a] = null;
    for (const [a, b] of slides) next[b] = board[a];
    board = next;
    return { board, from, to, slides };
  });
})();
