import { db } from '@/lib/db';
import type { GameRow, GameSource, MoveRow } from '@/lib/types';

export async function addGames(rows: GameRow[]): Promise<{ added: number; skipped: number }> {
  return db.transaction('rw', db.games, async () => {
    const existing = new Set((await db.games.bulkGet(rows.map((r) => r.id))).filter(Boolean).map((r) => r!.id));
    const fresh = rows.filter((r, i) => !existing.has(r.id) && rows.findIndex((x) => x.id === r.id) === i);
    const importedAt = Date.now(); // stored now, however long ago the fetch began
    await db.games.bulkAdd(fresh.map((r) => ({ ...r, importedAt })));
    return { added: fresh.length, skipped: rows.length - fresh.length };
  });
}

/** When this player's oldest and newest stored games from a site were played; neither without any. */
export async function dateRange(source: GameSource, username: string): Promise<{ oldest?: number; latest?: number }> {
  const u = username.toLowerCase();
  let oldest: number | undefined, latest: number | undefined;
  await db.games.where('source').equals(source).each((g) => {
    const mine = (g.userColor === 'white' ? g.white : g.black).toLowerCase();
    if (mine !== u) return;
    if (latest === undefined || g.date > latest) latest = g.date;
    if (oldest === undefined || g.date < oldest) oldest = g.date;
  });
  return { oldest, latest };
}
export const latestDate = async (source: GameSource, username: string) => (await dateRange(source, username)).latest;

export const listGames = (): Promise<GameRow[]> => db.games.orderBy('date').reverse().toArray();
export const getGame = (id: string): Promise<GameRow | undefined> => db.games.get(id);
/** Many games' moves up to ply `upTo` (all by default), in ply order within a game. One quick range read per game, in one
 *  transaction: Dexie's inAnyRange steps through a cursor, and took 5 s for 500 games' openings where this takes 0.1 s. */
export const movesOf = (ids: string[], upTo = Infinity): Promise<MoveRow[]> => db.transaction('r', db.moves, async () =>
  (await Promise.all(ids.map((id) => db.moves.where('[gameId+ply]').between([id, 0], [id, upTo], true, true).toArray()))).flat());
export const getMoves = (id: string): Promise<MoveRow[]> => db.moves.where('gameId').equals(id).sortBy('ply');
