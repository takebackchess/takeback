import { Chess } from 'chess.js';
import { parseUci, Position, uci } from '@/lib/bot/board';
import { search } from '@/lib/bot/search';
import type { Line } from '@/lib/puzzles/candidates';
import { tryMove } from '@/lib/puzzles/line';

/** The first page is two panels, a short game against Sprout and a mistake out of that game. */
export const OWN_MOVES = 8;
/** A mistake to take back. `line`: Black's answer and what follows. `example`: out of another game, as this one had none. */
export type Own = { fen: string; played: string; good: string[]; line: string[]; example?: true };
export type First = { moves: string[]; own?: Own };

/** Castling while a pawn attacks the bishop: exd5 or any step out of the way keeps it. Checked with Stockfish at depth 18. */
export const EXAMPLE: Own = {
  fen: 'rnbqkb1r/pp3ppp/2p2n2/3pp3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 5', played: 'e1g1',
  good: ['c4b3', 'e4d5', 'c4e2', 'c4f1', 'c4d3'], line: ['d5c4', 'f3e5', 'f8d6'], example: true,
};

/** The game after `moves`, or undefined when one of them cannot be played. */
export function replay(moves: string[]): Chess | undefined {
  const c = new Chess();
  return moves.every((m) => tryMove(c, m)) ? c : undefined;
}
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === 'string');
/** Whether White has nothing more to play: eight moves and their answers, or the game ended before. */
export const gameOver = (moves: string[]) => moves.length >= OWN_MOVES * 2 || !!replay(moves)?.isGameOver();

/** What is stored may come from a backup file: a game or a mistake that does not fit is dropped. */
export function readFirst(v: unknown): First | undefined {
  const o = v as Partial<First> | undefined;
  if (!o || typeof o !== 'object' || !strings(o.moves) || o.moves.length > OWN_MOVES * 2 || !replay(o.moves)) return undefined;
  const w = o.own;
  const fits = () => {
    if (!w || typeof w.fen !== 'string' || typeof w.played !== 'string' || !strings(w.good) || !w.good.length || !strings(w.line)) return false;
    try { return [w.played, ...w.good].every((m) => tryMove(new Chess(w.fen), m)) && !w.good.includes(w.played); } catch { return false; }
  };
  return { moves: o.moves, own: fits() ? { fen: w!.fen, played: w!.played, good: w!.good, line: w!.line, ...(w!.example && { example: true as const }) } : undefined };
}

const clamp = (n: number) => Math.max(-1000, Math.min(1000, n)); // winning by more is still winning
/** The mistake with the engine's word on which moves are good enough: `findMistake` sees material, but no danger to the king (403).
 *  Without that word it stays as it was. Undefined when the engine finds nothing wrong with the move. */
export function graded(own: Own, lines?: Line[]): Own | undefined {
  if (!lines?.length) return own;
  const value = ({ score: { cp = 0, mate } }: Line) => clamp(mate === undefined ? cp : mate * 1000);
  const best = Math.max(...lines.map(value)), good = lines.filter((l) => value(l) >= best - 100).map((l) => l.uci);
  return good.includes(own.played) ? undefined : { ...own, good };
}
const breathe = () => new Promise((r) => { setTimeout(r, 0); });
/** White's worst move of the game, when it gave away two pawns or more. Runs here, without the engine, and never for longer than
 *  about `maxMs`: a first look at every move, then a closer one at the worst two. */
export async function findMistake(moves: string[], maxMs = 3000): Promise<Own | undefined> {
  const end = Date.now() + maxMs, left = () => end - Date.now();
  const c = new Chess(), seen: { fen: string; played: string; lost: number }[] = [];
  for (const [i, m] of moves.entries()) {
    const fen = c.fen();
    if (!tryMove(c, m)) return undefined;
    if (i % 2 || c.isCheckmate() || left() < maxMs / 2) continue;
    const best = search(Position.fromFen(fen), { depth: 3, top: 1, maxMs: 250 }).score;
    seen.push({ fen, played: m, lost: clamp(best) + clamp(c.isGameOver() ? 0 : search(Position.fromFen(c.fen()), { depth: 2, top: 1, maxMs: 250 }).score) });
    await breathe();
  }
  for (const s of seen.filter((x) => x.lost >= 150).sort((a, b) => b.lost - a.lost).slice(0, 2)) {
    if (left() < 300) return undefined;
    const p = Position.fromFen(s.fen), { root } = search(p, { depth: 3, maxMs: Math.min(1200, left()) });
    const best = clamp(root[0].score), mine = root.find((r) => uci(r.move) === s.played);
    if (mine && root.length > 1 && best - clamp(mine.score) >= 200) {
      p.make(parseUci(p, s.played)!);
      return { fen: s.fen, played: s.played, good: root.filter((r) => clamp(r.score) >= best - 100).map((r) => uci(r.move)),
        line: search(p, { depth: 3, top: 1, maxMs: 300 }).pv.map(uci) };
    }
    await breathe();
  }
  return undefined;
}
