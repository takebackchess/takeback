import { Chess, type Square } from 'chess.js';
import type { MoveRow } from '@/lib/types';
import { WIN_GONE } from './classify';
import { VALUE } from './motifs';
import { drop, grade, mateNote } from './notes';

/** The good moves' names in game review. Worked out when shown, never stored. */
export type Mark = 'brilliant' | 'great' | 'best' | 'excellent' | 'good';
/** Every kind of move, best to worst: the order of the overview. */
export const KINDS = ['brilliant', 'great', 'best', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder', 'missedWin'] as const;
export type Kind = (typeof KINDS)[number];
export type Bad = Exclude<Kind, Mark>;
export const EXCELLENT = 2; // a loss below this many points of win chance
export const GREAT = 20; // the second best move is this many points worse

/** What the side to move wins by taking on `at`, when both go on taking there and either may stop. */
function wins(c: Chess, at: Square): number {
  const cost = (s: Square) => VALUE[c.get(s)!.type];
  // not c.moves(): the list of every move with its name is far too slow for a whole game
  for (const from of c.attackers(at, c.turn()).sort((a, b) => cost(a) - cost(b))) {
    let mv;
    try { mv = c.move({ from, to: at, promotion: 'q' }); } catch { continue; } // pinned, or a king beside a guard
    const won = VALUE[mv.captured!] - wins(c, at);
    c.undo();
    return Math.max(0, won);
  }
  return 0;
}

/** The square of the piece the move gives up: taking it wins them two pawns or more, counting what the move itself took,
 *  and it was not lost before the move. */
export function sacrifice({ fen, uci }: Pick<MoveRow, 'fen' | 'uci'>): Square | undefined {
  const c = new Chess(fen), me = c.turn();
  let mv;
  try { mv = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { return undefined; }
  const took = mv.captured ? VALUE[mv.captured] : 0;
  // a pawn that has just become a piece costs only the pawn
  const given = c.board().flat().filter((p) => p && p.color === me && 'nbrq'.includes(p.type) && !(mv.promotion && p.square === mv.to))
    .map((p) => p!.square).filter((s) => wins(c, s) - took >= 2);
  if (!given.length) return undefined;
  // the position before with the other side to move: what it could already take
  const [men, turn, castling, , half, full] = fen.split(' ');
  const before = new Chess([men, turn === 'w' ? 'b' : 'w', castling, '-', half, full].join(' '), { skipValidation: true });
  return given.find((s) => wins(before, s === mv.to ? mv.from : s) < 2);
}

/** `prev` is the other player's move before it: taking back where they just landed is no great move. */
export function markOf(m: MoveRow, prev?: MoveRow): Mark | undefined {
  const g = grade(m);
  if (g !== 'best' && (g !== 'good' || mateNote(m))) return undefined; // a mate allowed or missed has its own words
  const loss = drop(m);
  if (loss < EXCELLENT && m.gap !== undefined && m.winBefore !== undefined && m.winAfter !== undefined
    && m.winAfter >= 50 && m.winBefore - m.gap < 90 && sacrifice(m)) return 'brilliant';
  if (g === 'best') return (m.gap ?? 0) >= GREAT && (m.winAfter ?? 0) >= 40 && m.uci.slice(2, 4) !== prev?.uci.slice(2, 4) ? 'great' : g;
  return loss < EXCELLENT ? 'excellent' : 'good';
}

/** A bad move's kind, the one it is signed, named and counted as: a small loss goes with the inaccuracies, a won game thrown away whole
 *  with the blunders. What is stored, and so what becomes a puzzle, stays finer (`cls`). */
export function badOf(m: MoveRow): Bad | undefined {
  const g = grade(m);
  if (g === 'missedWin' && drop(m) >= WIN_GONE) return 'blunder';
  return g === 'imprecise' ? 'inaccuracy' : g === 'best' || g === 'good' ? undefined : g;
}

/** Any move's kind. None when it is not analysed or a mate note speaks for it. */
export const kindOf = (m: MoveRow, prev?: MoveRow): Kind | undefined => badOf(m) ?? markOf(m, prev);
