import { ACCURACY_V, gameAccuracy } from '@/lib/analysis/classify';
import { db, writeAsIs } from '@/lib/db';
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

/** Set to 'new' when games were counted again, to 'seen' once the player has read why (components/AccuracyNote.tsx). */
export const RECOUNT_KEY = 'blindspot:accuracyNote';
let recounting: Promise<unknown> = Promise.resolve(); // one page's readers share the work instead of doing it side by side
/** The accuracy of games counted an older way, counted again from the moves they keep, all at once: no page averages the
 *  two ways. Everything that shows an accuracy reads its games through here. */
export function freshAccuracy(games: GameRow[]): Promise<GameRow[]> {
  const run = recounting.then(async () => {
    const asked = games.filter((g) => g.accuracy && g.accuracy.v !== ACCURACY_V);
    if (!asked.length) return games;
    // a reader that waited finds the stored rows counted already
    const now = new Map((await db.games.bulkGet(asked.map((g) => g.id))).flatMap((g) => (g ? [[g.id, g.accuracy] as const] : [])));
    const old = asked.filter((g) => now.get(g.id)?.v !== ACCURACY_V);
    const moves = new Map<string, MoveRow[]>();
    for (const m of await movesOf(old.map((g) => g.id))) { const l = moves.get(m.gameId); if (l) l.push(m); else moves.set(m.gameId, [m]); }
    for (const g of old) {
      const ms = moves.get(g.id);
      now.set(g.id, ms?.every((m) => m.winBefore !== undefined && m.winAfter !== undefined)
        ? gameAccuracy(ms.map((m) => ({ mover: m.fen.split(' ')[1] as 'w' | 'b', before: m.winBefore!, after: m.winAfter! })))
        : undefined); // nothing to count from (yet): no number shown rather than one of the old kind
    }
    // worked out from the moves, so not an edit: these copies must not beat a game changed on another device
    const done = old.filter((g) => now.get(g.id));
    if (done.length) await db.transaction('rw', db.games, async (tx) => { writeAsIs(tx); await db.games.bulkUpdate(done.map((g) => ({ key: g.id, changes: { accuracy: now.get(g.id) } }))); });
    if (done.length) try { if (!localStorage.getItem(RECOUNT_KEY)) localStorage.setItem(RECOUNT_KEY, 'new'); } catch {} // no storage: no note
    for (const g of asked) g.accuracy = now.get(g.id);
    return games;
  });
  recounting = run.catch(() => {});
  return run;
}

export const listGames = (): Promise<GameRow[]> => db.games.orderBy('date').reverse().toArray().then(freshAccuracy);
export const getGame = (id: string): Promise<GameRow | undefined> => db.games.get(id).then(async (g) => g && (await freshAccuracy([g]))[0]);
/** Many games' moves up to ply `upTo` (all by default), in ply order within a game. One quick range read per game, in one
 *  transaction: Dexie's inAnyRange steps through a cursor, and took 5 s for 500 games' openings where this takes 0.1 s. */
export const movesOf = (ids: string[], upTo = Infinity): Promise<MoveRow[]> => db.transaction('r', db.moves, async () =>
  (await Promise.all(ids.map((id) => db.moves.where('[gameId+ply]').between([id, 0], [id, upTo], true, true).toArray()))).flat());
export const getMoves = (id: string): Promise<MoveRow[]> => db.moves.where('gameId').equals(id).sortBy('ply');
