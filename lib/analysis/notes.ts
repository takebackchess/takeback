import { Chess, type Square } from 'chess.js';
import type { MoveClass, MoveRow } from '@/lib/types';

/** A move's grade: the stored class, with small losses that stay "good" there shown as imprecise. */
export type Grade = MoveClass | 'imprecise';
/** Win-chance drop (mover's view, 0-100) from which a "good" move reads as imprecise; inaccuracy starts at 10. */
export const IMPRECISE = 4;

export const drop = (m: MoveRow) => (m.winBefore !== undefined && m.winAfter !== undefined ? Math.max(0, m.winBefore - m.winAfter) : 0);
export const grade = (m: MoveRow): Grade | undefined => (m.cls === 'good' && drop(m) >= IMPRECISE ? 'imprecise' : m.cls);

/** A move that cost nothing by the numbers and is still no "good move": it lets them mate at once (the game was lost
 *  already), or it plays on where a mate stood on the board (the game stays won). */
export function mateNote(m: MoveRow): 'allows' | 'missed' | undefined {
  const mates = (c: Chess) => c.moves().some((s) => s.endsWith('#'));
  const c = new Chess(m.fen), missed = mates(c);
  try { c.move({ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), promotion: m.uci[4] }); } catch { return undefined; }
  return c.isCheckmate() ? undefined : mates(c) ? 'allows' : missed ? 'missed' : undefined;
}

/** Plan comments a move can get; each is a message key `note.<kind>`. */
export type Note = 'early_queen' | 'same_piece' | 'rim_knight' | 'castling_lost' | 'king_cover' | 'center_king';

const HOME_MINORS = { w: ['b1', 'c1', 'f1', 'g1'], b: ['b8', 'c8', 'f8', 'g8'] } as const;

/**
 * Plan comments on moves[i] (needs the moves before it). Rules of thumb, so they only speak up when the move
 * also cost something by the engine: a move the engine rates best is never criticised. At the strong level the
 * opening rules of thumb (OPENING_NOTES) stay quiet: that player knows them.
 */
export function moveNotes(moves: MoveRow[], i: number, level?: string): Note[] {
  const out = notesFor(moves, i);
  return level === 'strong' ? out.filter((n) => !OPENING_NOTES.has(n)) : out;
}

export const OPENING_NOTES: ReadonlySet<Note> = new Set<Note>(['early_queen', 'same_piece', 'rim_knight', 'castling_lost', 'center_king']);

function notesFor(moves: MoveRow[], i: number): Note[] {
  const m = moves[i];
  if (!m || m.cls === 'best' || drop(m) < 2) return [];
  const c = new Chess(m.fen);
  const side = c.turn();
  let mv;
  try { mv = c.move({ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), promotion: m.uci[4] }); } catch { return []; }
  const n = Math.ceil(m.ply / 2); // the mover's move number
  const out: Note[] = [];
  const before = new Chess(m.fen);
  const undeveloped = HOME_MINORS[side].filter((s) => { const p = before.get(s as Square); return p && p.color === side && (p.type === 'n' || p.type === 'b'); }).length;

  if (mv.piece === 'q' && n <= 8 && undeveloped >= 2) out.push('early_queen');
  // the same piece again: it starts where this side's previous move ended, while minor pieces wait at home
  const prev = moves[i - 2];
  if (prev && n <= 12 && mv.piece !== 'p' && mv.piece !== 'k' && prev.uci.slice(2, 4) === mv.from && !mv.captured && undeveloped >= 2) out.push('same_piece');
  if (mv.piece === 'n' && !mv.captured && (mv.to[0] === 'a' || mv.to[0] === 'h')) out.push('rim_knight');
  const rights = m.fen.split(' ')[2] ?? '-';
  const hadRights = side === 'w' ? /[KQ]/.test(rights) : /[kq]/.test(rights);
  if (mv.piece === 'k' && !mv.isKingsideCastle() && !mv.isQueensideCastle() && hadRights) out.push('castling_lost');
  // a pawn in front of a castled king steps forward
  const king = before.findPiece({ type: 'k', color: side })[0];
  const shield = king && (king[0] >= 'f' ? 'fgh' : king[0] <= 'c' ? 'abc' : '');
  const backRank = side === 'w' ? '1' : '8';
  if (mv.piece === 'p' && !mv.captured && shield && king[1] === backRank && shield.includes(mv.from[0]) && !hadRights && n > 8) out.push('king_cover');
  // once, at move 12: the king still in the centre with queens on
  const queens = before.findPiece({ type: 'q', color: 'w' }).length + before.findPiece({ type: 'q', color: 'b' }).length;
  if (n === 12 && king && king[0] === 'e' && king[1] === backRank && queens === 2 && !mv.isKingsideCastle() && !mv.isQueensideCastle()) out.push('center_king');
  return out;
}
