import type { MistakeRow } from '@/lib/types';
import type { LessonId, Pos } from './lesson';

// One position for each lesson that is otherwise made from your own games alone (350), so that it opens with a board for
// someone who has none. The first move is the engine's, by a pawn at least (Stockfish 19, depth 20); the rest is its line.
// Another move as good counts on the board.
const LINES = {
  conversion: { fen: '8/5pk1/6p1/5R1p/7P/6P1/p4PK1/8 w - - 0 40', line: 'f5a5 g7f6 a5a2' }, // a rook up, and their one hope is the pawn on a2
  endgame_technique: { fen: '8/3k4/8/8/3KP3/8/8/8 w - - 0 50', line: 'd4d5 d7e7 d5e5 e7d7 e5f6' }, // the king in front of its pawn: every other move draws
  wrong_trade: { fen: '8/8/4k1p1/3r3p/P2R1K1P/6P1/8/8 w - - 0 45', line: 'd4d5 e6d5 f4g5 d5c4 a4a5' }, // rooks off, and the a-pawn draws their king away
  pawn_break: { fen: 'rnbq1rk1/pp3pb1/2ppp3/6pQ/3PP3/2NB2P1/PPP3PP/R4RK1 w - - 0 13', line: 'e4e5 f7f5 e5f6' }, // queen and bishop point at h7, and the pawn stands in the way (a puzzle of the Lichess database)
  allowed_counterplay: { fen: '2r3k1/1p3ppp/p1n1p3/3pP3/3P4/P4N2/1P3PPP/R5K1 w - - 0 25', line: 'a1c1' }, // their rook would come in on the open file
  passive_piece: { fen: '3r2k1/1p3ppp/p2p4/3Pp3/4P3/1P6/P4PPP/R5K1 w - - 0 25', line: 'a1c1 a6a5 c1c7' }, // the rook in the corner
} satisfies Partial<Record<LessonId, { fen: string; line: string }>>;
/** A lesson with such a position; `learn.lesson.<id>.example` says why its move is good (366). */
export type ExampleId = keyof typeof LINES;

export type Own = Extract<Pos, { m: MistakeRow }>;
export const isExample = (p: Pos) => 'm' in p && String(p.m.id).startsWith('example:');
/** The position as a lesson plays one, or undefined where puzzles fill the lesson. The whole line is for reading; only its first move is asked. */
export function exampleOf(id: LessonId): Own | undefined {
  const x = id in LINES ? LINES[id as ExampleId] : undefined;
  return x && { on: true, m: { id: `example:${id}`, fen: x.fen, playedUci: '', bestUci: x.line.slice(0, 4) } as MistakeRow, solution: x.line.split(' ') };
}
