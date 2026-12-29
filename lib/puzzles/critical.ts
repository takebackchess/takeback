import { heldBack } from '@/lib/review/self';
import { Chess } from 'chess.js';
import { db } from '@/lib/db';
import { dueFirst, loadTimetable } from '@/lib/puzzles/again';
import type { GameRow, MoveRow } from '@/lib/types';

// A critical moment: one of your moves where the best move was far ahead of every other, and the game was still
// open. Found or missed in the game, it's worth drilling: these are the positions games are decided in.
export const CRITICAL_GAP = 15; // win % between the best and the second-best move
export const OPEN_MIN = 10; // win % before the move: outside 10–90 the game was already decided
export const OPEN_MAX = 90;

export type Critical = { id: string; gameId: string; ply: number; fen: string; bestUci: string; gap: number; found: boolean; date: number };

/** Trivial "only moves" (getting out of check, taking back a piece just taken) are not drills. */
export function trivial(m: MoveRow, prev: MoveRow | undefined): boolean {
  const c = new Chess(m.fen);
  if (c.inCheck()) return true;
  return !!prev && m.bestUci!.slice(2, 4) === prev.uci.slice(2, 4) && prev.san.includes('x');
}

/** The player's critical moments in these games: missed ones first, then newest game first, then biggest gap. */
export function criticalMoments(games: GameRow[], moves: MoveRow[]): Critical[] {
  const byGame = new Map(games.map((g) => [g.id, g]));
  const sorted = [...moves].sort((a, b) => (a.gameId < b.gameId ? -1 : a.gameId > b.gameId ? 1 : a.ply - b.ply));
  const out: Critical[] = [];
  sorted.forEach((m, i) => {
    const g = byGame.get(m.gameId);
    if (!g || m.gap === undefined || m.gap < CRITICAL_GAP || !m.bestUci || m.winBefore === undefined) return;
    if (m.fen.split(' ')[1] !== g.userColor[0]) return;
    if (m.winBefore < OPEN_MIN || m.winBefore > OPEN_MAX) return;
    const prev = sorted[i - 1]?.gameId === m.gameId ? sorted[i - 1] : undefined;
    if (trivial(m, prev)) return;
    out.push({ id: `${m.gameId}:${m.ply}`, gameId: m.gameId, ply: m.ply, fen: m.fen, bestUci: m.bestUci, gap: m.gap, found: m.uci === m.bestUci, date: g.date });
  });
  return out.sort((a, b) => Number(a.found) - Number(b.found) || b.date - a.date || b.gap - a.gap);
}

/** A game's critical moments, or null when its analysis has no second-line gaps (analysed before they existed). */
export const gameCritical = (g: GameRow, moves: MoveRow[]): Critical[] | null =>
  moves.some((m) => m.gap !== undefined) ? criticalMoments([g], moves) : null;

/** Done games carry their critical moments (saved at analysis); games done before that are worked out once here. */
export async function doneGames(): Promise<GameRow[]> {
  const games = await db.games.where('analysis').equals('done').toArray();
  const missing = games.filter((g) => g.critical === undefined);
  if (missing.length) {
    const moves = await db.moves.where('gameId').anyOf(missing.map((g) => g.id)).toArray();
    for (const g of missing) g.critical = gameCritical(g, moves.filter((m) => m.gameId === g.id));
    await db.games.bulkUpdate(missing.map((g) => ({ key: g.id, changes: { critical: g.critical } })));
  }
  return games;
}

/** Positions to drill now: the ones never solved here yet, and those missed before and due again (first).
 *  One solved with no miss is done for good. `scanned` = analysed games with critical moments worked out. */
export async function loadCritical(now = Date.now()): Promise<{ list: Critical[]; due: ReadonlySet<string> /* of the list, the ones missed before */; scanned: number; analysed: number }> {
  const [games, { rest, due }, held] = await Promise.all([doneGames(), loadTimetable('critical', now, Infinity), heldBack()]);
  const list = games.flatMap((g) => (held.has(g.id) ? [] : g.critical ?? [])).filter((c) => !rest.has(c.id));
  return { list: dueFirst(list.sort((a, b) => Number(a.found) - Number(b.found) || b.date - a.date || b.gap - a.gap), due), due, scanned: games.filter((g) => g.critical).length, analysed: games.length };
}

/** Sends the newest analysed games that predate critical moments back through analysis. */
export async function rescanRecent(limit = 20): Promise<number> {
  const old = (await doneGames()).filter((g) => g.critical === null).sort((a, b) => b.date - a.date).slice(0, limit);
  await db.games.bulkUpdate(old.map((g) => ({ key: g.id, changes: { analysis: 'pending' as const } })));
  return old.length;
}
