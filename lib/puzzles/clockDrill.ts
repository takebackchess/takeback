// Beat the clock (/puzzles/clock, 418): ten positions with one clear answer, your own and then easy puzzles to fill up, captures and checks first,
// against one clock that follows the player: shorter after three right in a row, longer after a miss.
import { db } from '@/lib/db';
import { toSan } from '@/lib/play/game';
import { heldBack } from '@/lib/review/self';
import { countsInStats } from '@/lib/stats';
import { dueFirst, loadTimetable } from './again';
import { doneGames, type Critical } from './critical';
import { pickPuzzle, type Puzzle } from './data';
import { metIds } from './missed';
import { EASIEST, getRating } from './rating';
import { toSessionStart } from './session';

export const SESSION = 10;
const GAMES = 200; // the newest ones
const MIN_PLY = 12; // before this it is book
const EASIER = 300; // under your puzzle rating

export const PACE_MIN_MS = 10_000, PACE_MAX_MS = 60_000;
const STEP_MS = 5000, RUN = 3;
/** `ms`: the next position's clock; `run`: right in a row; `off`: no clock. */
export type Pace = { ms: number; run: number; off?: boolean };
export const PACE: Pace = { ms: 30_000, run: 0 };

/** Three right in a row: 5 seconds less. A miss, or time up: 5 seconds more. */
export function nextPace(p: Pace, found: boolean): Pace {
  if (!found) return { ...p, ms: Math.min(PACE_MAX_MS, p.ms + STEP_MS), run: 0 };
  return p.run + 1 < RUN ? { ...p, run: p.run + 1 } : { ...p, ms: Math.max(PACE_MIN_MS, p.ms - STEP_MS), run: 0 };
}

const KEY = 'clockPace';
export async function loadPace(): Promise<Pace> {
  const v = (await db.settings.get(KEY))?.value as Partial<Pace> | undefined; // synced from other devices
  const ms = Number.isFinite(v?.ms) ? Math.min(PACE_MAX_MS, Math.max(PACE_MIN_MS, v!.ms!)) : PACE.ms;
  const run = v?.run === 1 || v?.run === 2 ? v.run : 0;
  return { ms, run, ...(v?.off === true && { off: true }) };
}
export const savePace = (p: Pace) => db.settings.put({ key: KEY, value: p });

/** `game`: where one of your own comes from; `puzzle`: the puzzle it is otherwise. */
export type ClockPosition = { id: string; fen: string; bestUci: string; game?: { id: string; ply: number }; puzzle?: Puzzle };

/** A capture or a check: what a player looks at first. */
export const isForcing = (p: { fen: string; bestUci: string }) => /[x+#]/.test(toSan(p.fen, p.bestUci) ?? '');

/** Your own positions to ask, from the critical moments (one clear answer, the game still open): due again first, then
 *  captures and checks, then the clearest. */
export function ownPositions(moments: Critical[], rest: ReadonlySet<string>, due: Set<string>): ClockPosition[] {
  const list = moments.filter((c) => c.ply >= MIN_PLY && !rest.has(c.id)).map((c) => ({ c, forcing: isForcing(c) }))
    .sort((a, b) => Number(b.forcing) - Number(a.forcing) || b.c.gap - a.c.gap)
    .map(({ c }) => ({ id: c.id, fen: c.fen, bestUci: c.bestUci, game: { id: c.gameId, ply: c.ply } }));
  return dueFirst(list, due);
}

async function easyPuzzles(n: number): Promise<ClockPosition[]> {
  const out: ClockPosition[] = [];
  if (n <= 0) return out;
  const [{ rating }, met] = await Promise.all([getRating(), metIds()]);
  try {
    while (out.length < n) {
      const p = await pickPuzzle(['mix'], Math.max(EASIEST, rating - EASIER), met, 0, undefined, 1);
      if (!p) break;
      met.add(p.id);
      const { fen, solution } = toSessionStart(p);
      out.push({ id: p.id, fen, bestUci: solution[0], puzzle: p });
    }
  } catch { /* the puzzle files can't load: the ones there will do */ }
  return out;
}

/** A round, easy first: captures and checks, then the quiet moves. Empty only when the puzzles can't load and no own
 *  position is left. */
export async function loadClock(now: number): Promise<{ list: ClockPosition[] }> {
  const [games, held, counts, { rest, due }] = await Promise.all([doneGames(), heldBack(), countsInStats(), loadTimetable('clock', now)]);
  const newest = games.filter((g) => !held.has(g.id) && counts(g)).sort((a, b) => b.date - a.date).slice(0, GAMES);
  const own = ownPositions(newest.flatMap((g) => g.critical ?? []), rest, due).slice(0, SESSION);
  const list = [...own, ...(await easyPuzzles(SESSION - own.length))].map((p) => ({ p, forcing: isForcing(p) }));
  return { list: list.sort((a, b) => Number(b.forcing) - Number(a.forcing)).map((x) => x.p) };
}
