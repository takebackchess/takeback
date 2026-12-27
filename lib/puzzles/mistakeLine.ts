import { Chess } from 'chess.js';
import { db } from '@/lib/db';
import type { MistakeRow } from '@/lib/types';

const MAX_PLIES = 5; // your three moves and the two replies between them

/**
 * The UCI solution for a "your mistakes" card: the engine's line from the mistake position (PV[0], PV[2], … yours,
 * the replies in between), up to five plies and ending on your move. A later move that isn't the engine's is
 * weighed by the engine like the first (PuzzleBoard's `alternative`), so a sound quiet move isn't graded a miss.
 * Without a usable line (older mistakes, or a PV that disagrees with bestUci) the card is the one move.
 */
export function mistakeLine(fen: string, bestUci: string, bestLine?: string[]): string[] {
  const c = new Chess(fen);
  const uci: string[] = [];
  try {
    for (const san of (bestLine ?? []).slice(0, MAX_PLIES)) {
      const m = c.move(san);
      uci.push(m.from + m.to + (m.promotion ?? ''));
    }
  } catch { /* stop at the first unplayable SAN */ }
  if (uci[0] !== bestUci) return [bestUci];
  return uci.slice(0, uci.length % 2 ? uci.length : uci.length - 1);
}

/** A mistake as the puzzle board starts it: the opponent's move that led there plays first, then the stored engine line. */
export async function mistakeStart(m: MistakeRow): Promise<{ before?: string; opening?: string; fen: string; solution: string[] }> {
  const [row, prev] = await db.moves.bulkGet([[m.gameId, m.ply], [m.gameId, m.ply - 1]]).catch(() => []); // nothing stored: the best move alone
  return { ...(prev && { before: prev.fen, opening: prev.uci }), fen: m.fen, solution: mistakeLine(m.fen, m.bestUci!, row?.bestLine) };
}
