import { Chess } from 'chess.js';
import { db } from '@/lib/db';
import { countsInStats } from '@/lib/stats';
import { heldBack } from '@/lib/review/self';
import type { AttemptRow, MistakeRow, MoveRow, Score } from '@/lib/types';
import { tryMove } from './line';
import { shuffle } from './judge';

// Compare two moves: a position from one of your mistakes, your move and the engine's, in random order. Pick the better.
export const SESSION = 20;
export const RECENT_MS = 30 * 864e5; // compared in the last 30 days: not asked again yet

export type Pair = { id: string; gameId: string; ply: number; fen: string; played: { uci: string; san: string }; best: { uci: string; san: string };
  bestFirst: boolean };
/** Scores from White's side, win chances the mover's (0–100); absent when the game's analysis has no row for it. */
export type Comparison = Pair & { playedScore?: Score; bestScore?: Score; playedWin?: number; bestWin?: number };

/** Up to `n` of your mistakes with a legal best move other than the one played, outside `held` (game ids) and `recent`
 *  (mistake ids), shuffled, each with its two moves in random order. */
export function pickPairs(mistakes: MistakeRow[], held: Set<string>, recent: Set<string>, n = SESSION, rand = Math.random): Pair[] {
  const out: Pair[] = [];
  for (const m of shuffle(mistakes, rand)) {
    if (out.length >= n) break;
    if (!m.bestUci || m.bestUci === m.playedUci || held.has(m.gameId) || recent.has(m.id)) continue;
    const p = tryMove(new Chess(m.fen), m.playedUci), b = tryMove(new Chess(m.fen), m.bestUci);
    if (!p || !b) continue;
    out.push({ id: m.id, gameId: m.gameId, ply: m.ply, fen: m.fen, played: { uci: m.playedUci, san: p.san }, best: { uci: m.bestUci, san: b.san }, bestFirst: rand() < 0.5 });
  }
  return out;
}

/** The played move's eval is its own row's; the best move's is the position's, which the move before left. */
export const withEvals = (p: Pair, row?: MoveRow, prev?: MoveRow): Comparison =>
  ({ ...p, playedScore: row?.score, bestScore: prev?.score, playedWin: row?.winAfter, bestWin: row?.winBefore });

/** Positions to compare now, and the compare answers so far. */
export async function loadCompare(now = Date.now()): Promise<{ list: Comparison[]; attempts: AttemptRow[] }> {
  const [held, all, attempts, counts] = await Promise.all([heldBack(), db.mistakes.toArray(), db.puzzleAttempts.filter((a) => a.mode === 'compare').toArray(), countsInStats()]);
  // speeds left out of stats are left out here too, as in the threat and clock drills
  const games = await db.games.bulkGet([...new Set(all.map((m) => m.gameId))]);
  const counted = new Set(games.flatMap((g) => (g && counts(g) ? [g.id] : [])));
  const mistakes = all.filter((m) => counted.has(m.gameId));
  const recent = new Set(attempts.filter((a) => now - a.at < RECENT_MS).map((a) => a.puzzleId));
  const pairs = pickPairs(mistakes, held, recent);
  const rows = await db.moves.bulkGet(pairs.flatMap((p): [string, number][] => [[p.gameId, p.ply], [p.gameId, p.ply - 1]]));
  return { list: pairs.map((p, i) => withEvals(p, rows[2 * i], rows[2 * i + 1])), attempts };
}
