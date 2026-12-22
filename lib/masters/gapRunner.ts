import { db } from '@/lib/db';
import { getMoves, listGames } from '@/lib/games';
import { explorer, explorerKey, RateLimited, SignInExpired, TokenMissing, TokenRejected } from '@/lib/masters/explorer';
import { findGap, type GapGame } from '@/lib/masters/gaps';
import type { GameRow, GapRow } from '@/lib/types';

// The opening-gaps check, one for the whole app: once started it goes on whatever page is open, keeps a row a game
// (db.gaps) and only ever looks up games that have none. The explorer keeps the pace (one lookup a second, a minute's
// pause on a 429).

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -';
const LOCK = 'blindspot:gaps'; // one tab looks up at a time

export type GapPhase = 'loading' | 'running' | 'done' | 'nogames' | 'elsewhere' /* another tab is checking */ | 'offline' | 'signin' | 'missing' | 'rejected' | 'rate' | 'error';
export type GapView = { phase: GapPhase; paused: boolean; total: number; rows: GapRow[]; opponents: Map<string, string> };
export const LOADING: GapView = { phase: 'loading', paused: false, total: 0, rows: [], opponents: new Map() };

let view = LOADING;
let running = false;
const subs = new Set<() => void>();
const set = (patch: Partial<GapView>) => { view = { ...view, ...patch }; subs.forEach((f) => f()); };
export const gapView = () => view;
export const watchGaps = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

type Game = GameRow & { result: GapGame['result'] };
const side = (g: GameRow) => (g.userColor === 'white' ? 'w' as const : 'b' as const);

/** The analysed games with no result yet for the side you played. */
export function unchecked(games: Game[], rows: GapRow[]): Game[] {
  const by = new Map(rows.map((r) => [r.gameId, r.userColor]));
  return games.filter((g) => by.get(g.id) !== side(g));
}

/** Shows what is kept and returns the games still to check. */
async function refresh(): Promise<Game[]> {
  const [all, kept] = await Promise.all([listGames(), db.gaps.toArray()]);
  const games = all.filter((g): g is Game => g.analysis === 'done' && g.result !== '*');
  const todo = unchecked(games, kept);
  const open = new Set(todo.map((g) => g.id)), known = new Map(games.map((g) => [g.id, g]));
  const rows = kept.filter((r) => known.has(r.gameId) && !open.has(r.gameId) && r.gap !== 'setup');
  const total = rows.length + todo.length;
  set({ rows, total, opponents: new Map(games.map((g) => [g.id, g.userColor === 'white' ? g.black : g.white])),
    ...(!todo.length && { phase: total ? 'done' : 'nogames' }) });
  return todo;
}

async function checkAll() {
  // again after the last one: games may have been analysed meanwhile
  for (let todo = await refresh(); todo.length; todo = await refresh()) {
    set({ phase: 'running' });
    for (const g of todo) {
      const moves = await getMoves(g.id);
      const game: GapGame = { id: g.id, userColor: side(g), result: g.result, sans: moves.map((m) => m.san) };
      // set-up positions have no master theory
      const gap = !moves.length || explorerKey(moves[0].fen) !== START ? 'setup' as const : await findGap(game, async (fen) => {
        const r = await explorer.lookup(fen);
        if (view.paused) set({ paused: false });
        return r;
      });
      const row: GapRow = { gameId: g.id, userColor: game.userColor, gap, sans: gap && typeof gap === 'object' ? game.sans.slice(0, gap.ply - 1) : [] };
      // a game deleted meanwhile leaves no row: its moves are gone, and it is checked if it is ever imported again
      const kept = await db.transaction('rw', db.games, db.gaps, async () => !!(await db.games.get(g.id)) && !!(await db.gaps.put(row)));
      set(!kept || gap === 'setup' ? { total: view.total - 1 } : { rows: [...view.rows, row] });
    }
  }
}

/** Checks the games not checked yet, if any; safe to call at every visit. */
export async function checkGaps(): Promise<void> {
  if (running) return void await refresh().catch(() => {});
  running = true;
  const release = explorer.holdPause(() => set({ paused: true }));
  try {
    if (!(await refresh()).length) return;
    if (!navigator.onLine) throw new Error('offline');
    const locks = navigator.locks as LockManager | undefined; // absent outside a secure context
    if (!locks) return await checkAll();
    const mine = await locks.request(LOCK, { ifAvailable: true }, async (lock) => { if (lock) await checkAll(); return !!lock; });
    if (mine) return;
    set({ phase: 'elsewhere' });
    await locks.request(LOCK, checkAll); // goes on here when that tab is done or closed
  } catch (e) {
    if (!navigator.onLine) window.addEventListener('online', () => void checkGaps(), { once: true });
    set({ phase: !navigator.onLine ? 'offline' : e instanceof SignInExpired ? 'signin' : e instanceof TokenMissing ? 'missing' : e instanceof TokenRejected ? 'rejected' : e instanceof RateLimited ? 'rate' : 'error' });
  } finally {
    release();
    running = false;
    if (view.paused) set({ paused: false });
  }
}
