import { Chess, type Move, type PieceSymbol } from 'chess.js';
import { VALUE } from '@/lib/analysis/motifs';
import { tryMove } from './line';

export type Piece = Exclude<PieceSymbol, 'k'>;
export type Why = { k: 'mate' | 'mateNext' | 'threat' } | { k: 'takes' | 'loses'; piece: Piece };

const worth = (p?: PieceSymbol) => (p ? VALUE[p] : 0);

/** Why a wrong move fails, as far as counting the pieces can tell: what the reply does, or what falls a move later.
 *  `line`: the engine's moves (UCI) after yours, their reply first. Undefined when it is none of these: better no
 *  reason than a wrong one. */
export function whyWrong(fen: string, uci: string, line: string[]): Why | undefined {
  const c = new Chess(fen);
  const mine = tryMove(c, uci), reply = mine && line[0] ? tryMove(c, line[0]) : undefined;
  if (!mine || !reply) return undefined;
  if (c.isCheckmate()) return { k: 'mate' };
  const won = worth(mine.captured);
  // once you have promoted, only a mate is a sure reason: what they take was a pawn, so "that takes your queen" would be false
  if (!mine.promotion && costs(c, reply, won)) return { k: 'takes', piece: reply.captured as Piece };
  if (!mine.promotion && !c.inCheck() && matesNow(c.fen())) return { k: 'threat' };
  const yours = line[1] ? tryMove(c, line[1]) : undefined, next = yours && line[2] ? tryMove(c, line[2]) : undefined;
  if (!next) return undefined;
  if (c.isCheckmate()) return { k: 'mateNext' };
  if (!mine.promotion && reply.captured && !yours!.captured && worth(reply.captured) > won) return { k: 'takes', piece: reply.captured as Piece };
  return !mine.promotion && !yours!.promotion && costs(c, next, won + worth(yours!.captured) - worth(reply.captured)) ? { k: 'loses', piece: next.captured as Piece } : undefined;
}

// Whether `m`, just played on `c`, takes more than you have won and can win back on that square.
function costs(c: Chess, m: Move, won: number): boolean {
  if (!m.captured) return false;
  const back = c.moves({ verbose: true }).some((x) => x.to === m.to) ? worth(m.promotion ?? m.piece) : 0;
  return worth(m.captured) > won + back;
}

// Whether the side that has just moved would mate if it could move again.
function matesNow(fen: string): boolean {
  const [board, turn, castling, , half, full] = fen.split(' ');
  try {
    return new Chess([board, turn === 'w' ? 'b' : 'w', castling, '-', half, full].join(' ')).moves().some((s) => s.endsWith('#'));
  } catch { return false; }
}
