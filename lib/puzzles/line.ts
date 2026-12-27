import { Chess, type Square } from 'chess.js';
import { plainMoves } from '@/lib/pgn/signs';
import type { AttemptRow, MoveRow } from '@/lib/types';

const ONTO_ROOK: Record<string, string> = { e1h1: 'e1g1', e1a1: 'e1c1', e8h8: 'e8g8', e8a8: 'e8c8' };

/** SAN or UCI, as every move box reads it (e8q, e8=q and e7e8q are e8=Q); undefined when illegal. Plays the move on `c`.
 *  A promotion must name its piece: chess.js reads e7e8 as a knight. The king onto its own rook (e1h1) castles. */
export function tryMove(c: Chess, input: string) {
  const text = plainMoves(input.trim()).replace(/([18])=?([qrbn])([+#?!]*)$/i, (_, rank: string, p: string, end: string) => `${rank}=${p.toUpperCase()}${end}`);
  let m;
  try { m = c.move(text); } catch {
    const to = ONTO_ROOK[text];
    if (!to || c.get(text.slice(0, 2) as Square)?.type !== 'k') return undefined;
    try { return c.move(to); } catch { return undefined; }
  }
  if (!m.promotion || /=[QRBN][+#?!]*$/.test(text)) return m;
  c.undo();
  return undefined;
}

/** Win % the game move lost by the analysis; undefined when it wasn't scored. */
export const winCost = (m: Pick<MoveRow, 'winBefore' | 'winAfter'>) =>
  (m.winBefore !== undefined && m.winAfter !== undefined ? Math.max(0, m.winBefore - m.winAfter) : undefined);

/** Whether a win % cost is worth saying: under 1 point it is the eval's noise (two searches of the same best move
 *  differ that much), and would read "cost 1%" or "0%". */
export const costs = (cost: number | undefined): cost is number => cost !== undefined && cost >= 1;

/** A typed line, "1. Nf3 e5 2.Qa4", as its moves: move numbers dropped. */
// Move numbers ("12.", "12...", "12. ...", "12…", a bare "12") and results ("1-0", "1/2-1/2", "*") are dropped; "e8q" is read as "e8=Q".
export const lineMoves = (text: string) => plainMoves(text).trim().split(/\s+/)
  .map((s) => s.replace(/^\d*\.+/, '').replace(/^([a-h][18])([qrbn])$/, (_, sq: string, p: string) => `${sq}=${p.toUpperCase()}`))
  .filter((s) => s && !/^\d+$/.test(s) && !/^(1-0|0-1|1\/2-1\/2|½-½|\*)$/.test(s));

/** Whether `typed` (SAN or UCI) is the move `uci` in `fen`. */
export function sameMove(fen: string, typed: string, uci: string) {
  const m = tryMove(new Chess(fen), typed);
  return !!m && m.from + m.to + (m.promotion ?? '') === uci;
}

/**
 * A move off the stored line, weighed by the engine (`ok`; undefined: it couldn't say, e.g. a cold worker timed out).
 * Returns how many of that move count towards depth when the puzzle ends solved, or null for a miss. An engine that
 * can't say never makes a miss of a possibly sound move: past the first move it ends the puzzle solved up to there (the
 * move itself not counted); the first move, which decides a mistake card, is undefined: ask for another, record nothing.
 */
export function offLine(ok: boolean | undefined, first: boolean): 0 | 1 | null | undefined {
  if (ok !== undefined) return ok ? 1 : null;
  return first ? undefined : 0;
}

export type LineStep = { fen: string; last: [string, string]; san: string };

/** SAN or UCI moves from `fen` as positions to step through; the line stops at an illegal move. */
export function lineSteps(fen: string, moves: string[]): LineStep[] {
  const c = new Chess(fen);
  const out: LineStep[] = [];
  for (const u of moves) {
    const m = tryMove(c, u);
    if (!m) break;
    out.push({ fen: c.fen(), last: [m.from, m.to], san: m.san });
  }
  return out;
}

/** The ply of the move played from `fen`, by the FEN's own move number: 1 is White's first, and a game from a set-up
 *  position starts where its board says, not at 1. */
export const fenPly = (fen: string) => { const [, side, , , , full] = fen.split(' '); return (Number(full) || 1) * 2 - (side === 'b' ? 0 : 1); };
/** That move's number: "40." for White, "40..." for Black. */
export const moveNo = (fen: string) => { const p = fenPly(fen); return `${Math.ceil(p / 2)}${p % 2 ? '.' : '...'}`; };

/** "1. e4", "1... e5", or just "e5" inside a line, numbered from the FEN's move number. */
export function lineTokens(fen: string, steps: { san: string }[]): string[] {
  const ply0 = fenPly(fen);
  return steps.map((s, i) => { const p = ply0 + i; return p % 2 ? `${(p + 1) / 2}. ${s.san}` : i === 0 ? `${p / 2}... ${s.san}` : s.san; });
}

const DAY = 86_400_000;
type Depth = { depth: number; of: number; n: number };

/** S6: moves found before the first error, summed over lines with two or more of your moves: the last 30 days and before. */
export function depthSplit(attempts: AttemptRow[], now = Date.now()): { recent: Depth; before: Depth } {
  const out = { recent: { depth: 0, of: 0, n: 0 }, before: { depth: 0, of: 0, n: 0 } };
  for (const a of attempts) {
    if (a.depth === undefined || a.of === undefined || a.of < 2) continue;
    const s = a.at >= now - 30 * DAY ? out.recent : out.before;
    s.n++;
    s.depth += a.depth;
    s.of += a.of;
  }
  return out;
}
