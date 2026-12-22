import { Chess, type Square } from 'chess.js';

/** True when from-to is a legal promotion. Only a legal one: on a blind board the question would give the pawn away. */
export function needsPromotion(fen: string, from: string, to: string): boolean {
  return new Chess(fen).moves({ square: from as Square, verbose: true }).some((m) => m.to === to && m.promotion);
}
