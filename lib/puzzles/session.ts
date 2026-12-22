import { Chess } from 'chess.js';
import type { Puzzle } from './data';
import { tryMove } from './line';

export type Step = { kind: 'correct'; reply?: string } | { kind: 'solved' } | { kind: 'wrong' };

const uciOf = (m: { from: string; to: string; promotion?: string }) => m.from + m.to + (m.promotion ?? '');
const parseUci = (u: string) => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });

export function createSession(fen: string, solution: string[]) {
  const chess = new Chess(fen);
  let i = 0;
  return {
    fen: () => chess.fen(),
    next: () => solution[i],
    solutionLeft: () => solution.slice(i),
    play(input: string): Step {
      const move = tryMove(chess, input);
      if (!move) return { kind: 'wrong' };
      const last = i === solution.length - 1;
      if (uciOf(move) !== solution[i] && !(last && chess.isCheckmate())) { chess.undo(); return { kind: 'wrong' }; }
      i++;
      if (i >= solution.length) return { kind: 'solved' };
      const reply = solution[i++];
      chess.move(parseUci(reply));
      return i >= solution.length ? { kind: 'solved' } : { kind: 'correct', reply };
    },
  };
}

export function toSessionStart(p: Puzzle) {
  const c = new Chess(p.fen);
  c.move(parseUci(p.moves[0]));
  return { before: p.fen, fen: c.fen(), opening: p.moves[0], solution: p.moves.slice(1) };
}
