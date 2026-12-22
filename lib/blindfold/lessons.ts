import type { Aid } from './aids';
import type { StageSlug } from './stages';
import { knightRing, piecesOf, walk, type Pieces } from './tasks';

/** One picture of a lesson's worked example; its words are blindfold.lesson.<slug>.step.<n>. */
export type Step = { aid: Aid; pieces?: Pieces; marks?: string[]; lines?: string[][]; cross?: boolean };

const after = (moves: string) => piecesOf(walk(moves.split(' ')).chess);
const HOLD: Pieces = { b5: 'wb', e1: 'wr', c6: 'bn', e7: 'bq' };
const MATE: Pieces = { g8: 'bk', f7: 'bp', g7: 'bp', h7: 'bp' };
const PUZZLE: Pieces = { ...MATE, a8: 'br', c6: 'bn', g1: 'wk', e1: 'wr', f3: 'wb', g2: 'wp', h2: 'wp' };

export const LESSONS: Record<StageSlug, Step[]> = {
  board: [
    { aid: 3, cross: true },
    { aid: 3, cross: true, marks: ['a1', 'h1', 'a8', 'h8', 'd4', 'e4', 'd5', 'e5'] },
    { aid: 2, cross: true, marks: ['e4', 'f3'], lines: [['e4', 'f3']] },
    { aid: 1, marks: ['f3'] },
  ],
  lines: [
    { aid: 3, lines: [['a1', 'h8'], ['h1', 'a8']] },
    { aid: 3, pieces: { b1: 'wb' }, lines: [['b1', 'h7']] },
    { aid: 2, pieces: { b1: 'wb', f1: 'wb' }, lines: [['b1', 'h7'], ['f1', 'a6']] },
    { aid: 1, marks: ['d3'], lines: [['b1', 'h7'], ['f1', 'a6']] },
  ],
  knight: [
    { aid: 3, pieces: { d4: 'wn' }, marks: knightRing('d4') },
    { aid: 3, pieces: { g1: 'wn' }, marks: knightRing('e5') },
    { aid: 2, pieces: { g1: 'wn' }, marks: ['f3'], lines: [['g1', 'f3', 'e5']] },
    { aid: 1, pieces: { f3: 'wp' }, lines: [['g1', 'h3', 'f4', 'd3', 'e5']] },
  ],
  pieces: [
    { aid: 3, pieces: HOLD },
    { aid: 3, pieces: HOLD, lines: [['b5', 'c6']] },
    { aid: 3, pieces: HOLD, lines: [['b5', 'c6'], ['e1', 'e7']] },
    { aid: 1, lines: [['b5', 'c6'], ['e1', 'e7']] },
  ],
  moves: [
    { aid: 3, pieces: after('e4 e5') },
    { aid: 3, pieces: after('e4 e5 Nf3'), lines: [['f3', 'e5']] },
    { aid: 3, pieces: after('e4 e5 Nf3 Nc6'), lines: [['f3', 'e5'], ['c6', 'e5']] },
    { aid: 1, lines: [['f1', 'b5', 'c6']] },
  ],
  mate: [
    { aid: 2, pieces: { g8: 'bk' } },
    { aid: 2, pieces: MATE, marks: ['f8', 'h8'] },
    { aid: 2, pieces: { ...MATE, g1: 'wk', e1: 'wr' }, lines: [['e1', 'e8']] },
    { aid: 1, lines: [['e1', 'e8', 'h8']] },
  ],
  puzzles: [
    { aid: 3, pieces: PUZZLE, marks: ['g1', 'g8'] },
    { aid: 3, pieces: PUZZLE, lines: [['f3', 'c6'], ['e1', 'e8']] },
    { aid: 1, lines: [['f3', 'c6']] },
  ],
  endings: [
    { aid: 3, pieces: { d4: 'wk', e4: 'wr', g6: 'bk' }, lines: [['e4', 'e8'], ['e4', 'h4']] },
    { aid: 3, pieces: { d4: 'wk', e5: 'wr', g6: 'bk' }, lines: [['e5', 'e8'], ['e5', 'h5']] },
    { aid: 1, marks: ['g6'], lines: [['e5', 'e8'], ['e5', 'h5']] },
  ],
  games: [
    { aid: 3, pieces: after('e4 e5 Nf3 Nc6 Bc4 Bc5') },
    { aid: 3, pieces: after('e4 e5 Nf3 Nc6 Bc4 Bc5 c3'), marks: ['c3'] },
    { aid: 1, lines: [['c4', 'f7'], ['c5', 'f2']] },
  ],
};
