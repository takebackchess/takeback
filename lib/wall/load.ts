import { db } from '@/lib/db';
import { heldBack } from '@/lib/review/self';
import type { AttemptRow, GameRow, MistakeRow } from '@/lib/types';

/** One of your games as a board on the wall: the position before the move that cost you most. `found` is your last try
 *  at it (absent: not tried yet). */
export type Tile = { m: MistakeRow; game: GameRow; found?: boolean };
export const WALL_MAX = 60; // shortcut: the newest 60 games; page through the rest if people ask for them

/** Your analysed games with a mistake that has an answer, newest first. `held`: games waiting for your own review. */
export function tiles(games: GameRow[], mistakes: MistakeRow[], attempts: AttemptRow[], held: Set<string> = new Set()): Tile[] {
  const worst = new Map<string, MistakeRow>();
  for (const m of mistakes) if (m.bestUci && m.winDrop > (worst.get(m.gameId)?.winDrop ?? -1)) worst.set(m.gameId, m);
  const last = new Map<string, AttemptRow>();
  for (const a of attempts) if (a.mode === 'mistakes' && a.at >= (last.get(a.puzzleId)?.at ?? 0)) last.set(a.puzzleId, a);
  return games.flatMap((game) => {
    const m = worst.get(game.id);
    return m && game.analysis === 'done' && !held.has(game.id) ? [{ m, game, found: last.get(m.id)?.solved }] : [];
  }).sort((a, b) => b.game.date - a.game.date).slice(0, WALL_MAX);
}

/** The wall as it stands now, whether games are still being analysed for it, and how many wait for your own review. */
export async function loadWall(): Promise<{ list: Tile[]; waiting: number; held: number }> {
  const [games, mistakes, attempts, held] = await Promise.all([db.games.toArray(), db.mistakes.toArray(), db.puzzleAttempts.toArray(), heldBack()]);
  return { list: tiles(games, mistakes, attempts, held), waiting: games.filter((g) => g.analysis === 'pending').length, held: held.size };
}
