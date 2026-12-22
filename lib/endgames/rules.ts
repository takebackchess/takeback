// End rules for the endgame syllabus, judged by the Lichess tablebase. No '@/' imports: scripts/verify-endgames.mjs
// loads this file with Node's type stripping.
//
// After each of your moves the tablebase gives the result for your opponent, now to move:
// - goal 'win': it must stay a win for you ('loss' for them). You succeed on mate, or on reaching a position the
//   tablebase still calls won where they have a bare king against your queen or rook, or you are a queen's worth of
//   material up (a promoted pawn, a won rook). Any other result, a draw by the rules (repetition, fifty moves), or
//   `limit` moves without succeeding is a failure: so dawdling ends the attempt before a fifty-move draw is possible.
// - goal 'draw': it must not become a win for them. You succeed when the game is drawn by the rules (stalemate,
//   bare kings, repetition, fifty moves) or after holding for `limit` moves. A dead draw (deadDraw) ends the drill as held at once.
// Either way the tablebase plays its most testing reply (bestMove, attackMove), not just any move keeping its result.
import { Chess } from 'chess.js';

export type Category =
  | 'win' | 'unknown' | 'syzygy-win' | 'maybe-win' | 'cursed-win' | 'draw'
  | 'blessed-loss' | 'maybe-loss' | 'syzygy-loss' | 'loss';
export type TbMove = { uci: string; san: string; category: Category /* for the side to move after it */;
  zeroing?: boolean /* a pawn move or capture */; dtz?: number | null /* for the side to move after it */;
  dtm?: number | null /* mate distance for the side to move after it, when the tablebase has it (up to 5 men) */;
  dead?: boolean /* it stalemates, or leaves too little material to mate */ };
export type Tb = { fen?: string /* the position asked about: lets bestMove see material left hanging */;
  category: Category /* for the side to move */; dtz: number | null; dtm: number | null; checkmate: boolean; moves: TbMove[] };
export type Goal = 'win' | 'draw';
export type Status = 'playing' | 'checkmate' | 'stalemate' | 'draw' | 'resigned';
export type Verdict = 'play' | 'won' | 'held' | 'failed';

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** A won position needing no more technique: their bare king against your queen or rook, or a queen's worth up. */
export function trivialWin(fen: string, you: 'w' | 'b'): boolean {
  let mine = 0, theirs = 0, theirMen = 0, heavy = false;
  for (const ch of fen.split(' ')[0]) {
    const v = VALUE[ch.toLowerCase()];
    if (v === undefined) continue;
    const yours = (ch === ch.toUpperCase()) === (you === 'w');
    if (yours) { mine += v; if (ch.toLowerCase() === 'q' || ch.toLowerCase() === 'r') heavy = true; }
    else { theirs += v; if (ch.toLowerCase() !== 'k') theirMen++; }
  }
  return (theirMen === 0 && heavy) || mine - theirs >= 9;
}

/** Whether a move keeps your goal, from the tablebase category for the opponent after it. */
export const keeps = (goal: Goal, theirs: Category) =>
  // maybe-loss: the tablebase can't tell near the fifty-move boundary; give the benefit of the doubt (cursed and blessed
  // results are real: the fifty-move rule decides them)
  goal === 'win' ? theirs === 'loss' || theirs === 'maybe-loss' : theirs !== 'win' && theirs !== 'maybe-win' && theirs !== 'syzygy-win';

/** The verdict after your `made`-th move, from the position after it, its game status and the tablebase category for the opponent. */
export function judge(goal: Goal, limit: number, you: 'w' | 'b', fenAfter: string, status: Status, theirs: Category, made: number): Verdict {
  if (goal === 'win') {
    if (status === 'checkmate') return 'won';
    if (status !== 'playing' || !keeps(goal, theirs)) return 'failed';
    if (trivialWin(fenAfter, you)) return 'won';
    return made >= limit ? 'failed' : 'play';
  }
  if (!keeps(goal, theirs)) return 'failed';
  if (status !== 'playing' || deadDraw(fenAfter, you, theirs)) return 'held'; // your mate counts too
  return made >= limit ? 'held' : 'play';
}

/** The verdict after the tablebase's reply: a game it ends is a draw by the rules (it never walks into mate), or its mate. */
export function judgeReply(goal: Goal, status: Status): Verdict {
  if (status === 'playing') return 'play';
  return goal === 'draw' && status !== 'checkmate' ? 'held' : 'failed';
}

// For you, the side to move after the tablebase's move: worst first
const WORST: Category[] = ['loss', 'syzygy-loss', 'maybe-loss', 'blessed-loss', 'draw', 'unknown', 'cursed-win', 'maybe-win', 'syzygy-win', 'win'];

/** A draw with nothing left to play for: too little material to mate, or a tablebase draw without pawns where the
 *  attacker has no more material than you (rook against rook, queen against queen, their rook against your rook and
 *  minor). `category` is the tablebase result for the side to move, whichever side that is. */
export function deadDraw(fen: string, you: 'w' | 'b', category: Category): boolean {
  if (new Chess(fen).isInsufficientMaterial()) return true;
  const board = fen.split(' ')[0];
  if (category !== 'draw' || /p/i.test(board)) return false;
  let mine = 0, theirs = 0;
  for (const ch of board) {
    const v = VALUE[ch.toLowerCase()];
    if (v === undefined) continue;
    if ((ch === ch.toUpperCase()) === (you === 'w')) mine += v; else theirs += v;
  }
  return theirs <= mine;
}

/** The tablebase's most testing reply, from the one answer (attackMove asks a few more). In order: never a move that
 *  ends the game (stalemate, dead material) if another will do; the worst result for you; within it, the fastest win
 *  when you are losing, the longest resistance (DTM when the tablebase has it, else DTZ) when you are winning; a move
 *  that leaves no material hanging (no pawn thrown away to reach a simpler draw); a pawn advance; attacking your draw,
 *  a move that keeps material on the board (captures and trades end the test), defending your win, a capture; a check.
 *  Ties keep the tablebase's own order. */
export function bestMove(tb: Tb, goal: Goal = 'win'): TbMove | undefined {
  return ranked(tb, goal)[0];
}

const check = (m: TbMove) => m.san.includes('+');
const BIG = Number.MAX_SAFE_INTEGER; // an unknown distance ranks after the known ones
const rankOf = (m: TbMove, goal: Goal, fen?: string) => {
  const worst = WORST.indexOf(m.category);
  const fast = worst >= 0 && worst < 4 ? 1 : -1; // you lose after it: the shortest win, else the longest resistance
  const far = (d: number | null | undefined) => (d == null ? BIG : fast * Math.abs(d));
  const capture = m.san.includes('x');
  return [Number(!!m.dead), worst < 0 ? WORST.length : worst /* unknown ones last */, far(m.dtm), far(m.dtz),
    Number(!!fen && hangs(fen, m.uci)), Number(!(m.zeroing && !capture)), Number(goal === 'draw' ? capture : !capture),
    Number(!check(m))];
};
const order = (a: number[], b: number[]) => { const i = a.findIndex((x, k) => x !== b[k]); return i < 0 ? 0 : a[i] - b[i]; };
/** The moves in bestMove's order (stable, so the tablebase's own order breaks ties). */
const ranked = (tb: Tb, goal: Goal) => tb.moves.map((m) => [m, rankOf(m, goal, tb.fen)] as const).sort((a, b) => order(a[1], b[1])).map(([m]) => m);

const WORTH: Record<string, number> = { ...VALUE, k: 100 };
/** After `uci` from `fen`, whether the other side can win material at once: take a man left undefended, or one worth
 *  more than the taker. shortcut: one capture deep, pins ignored; enough to see a pawn thrown away. */
export function hangs(fen: string, uci: string): boolean {
  try {
    const c = new Chess(fen);
    const mover = c.turn();
    c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return c.moves({ verbose: true }).some((x) => {
      if (!x.captured) return false;
      const after = new Chess(c.fen());
      after.move(x);
      return !after.isAttacked(x.to, mover) || WORTH[x.captured] > WORTH[x.piece];
    });
  } catch {
    return false;
  }
}

/** Looking one move further than bestMove: of its best tries (the same class in all but the check), at most two quiet
 *  moves and two checks, the one that leaves you the fewest replies keeping your goal (then the most that lose it),
 *  asked of the tablebase one position at a time (`ask` caches by FEN). Ties go to the quiet move, so the real quiet
 *  tries are met, not only checks. Any error, or `signal` aborted (the caller's time budget, or leaving): bestMove's
 *  choice. */
export async function attackMove(tb: Tb, fen: string, ask: (fen: string, signal: AbortSignal) => Promise<Tb>,
  signal: AbortSignal = new AbortController().signal, goal: Goal = 'draw'): Promise<TbMove | undefined> {
  const all = ranked({ ...tb, fen: tb.fen ?? fen }, goal);
  const top = all[0];
  if (!top) return undefined;
  const cls = (m: TbMove) => rankOf(m, goal, tb.fen ?? fen).slice(0, -1);
  const first = cls(top);
  const tier = all.filter((m) => order(cls(m), first) === 0);
  const tries = [...tier.filter((m) => !check(m)).slice(0, 2), ...tier.filter(check).slice(0, 2)];
  if (tries.length < 2) return top;
  let best = top, score = [Infinity, Infinity];
  try {
    for (const m of tries) {
      if (signal.aborted) return top;
      const c = new Chess(fen);
      c.move(m.san);
      const replies = (await ask(c.fen(), signal)).moves;
      const left = replies.filter((x) => keeps(goal, x.category)).length;
      const s = [left, -(replies.length - left)];
      if (order(s, score) < 0) { best = m; score = s; }
    }
  } catch {
    return top;
  }
  return best;
}

/** Legal, at most 7 men, not over, and the side to move named: what a syllabus FEN must be. */
export function validStart(fen: string): boolean {
  try {
    const c = new Chess(fen);
    const [board, side] = fen.split(' ');
    if (new Chess(`${board} ${side === 'w' ? 'b' : 'w'} - - 0 1`).isCheck()) return false; // chess.js lets the side not to move stand in check
    return !c.isGameOver() && board.replace(/[^a-z]/gi, '').length <= 7;
  } catch {
    return false;
  }
}
