import { TAGGED, parseInitialMs, timeControlOf, timePeriods } from '@/lib/analysis/tags';
import { CRITICAL_GAP, OPEN_MAX, OPEN_MIN, trivial } from '@/lib/puzzles/critical';
import { db, writeAsIs } from '@/lib/db';
import type { GameRow, MoveRow } from '@/lib/types';

/** The first period's increment ("40/5400+30:1800+30" → 30 s); 0 without one. */
export const incrementMs = (timeControl?: string) => timePeriods(timeControl)?.[0].incMs ?? 0;

/** At full move `move` (1, 2, ...): its period's increment, and the time the next period adds when the move ends one
 *  (FIDE's 1800 s after move 40). Undefined without a usable time control. */
export function periodAt(timeControl: string | undefined, move: number): { incMs: number; bonusMs: number } | undefined {
  const ps = timePeriods(timeControl);
  if (!ps) return undefined;
  let end = 0;
  for (const [k, p] of ps.entries()) {
    if (p.moves === undefined) return { incMs: p.incMs, bonusMs: 0 };
    end += p.moves;
    if (move <= end) return { incMs: p.incMs, bonusMs: move === end ? ps[k + 1]?.ms ?? 0 : 0 };
  }
  // shortcut: a last period with a move count ("40/7200") isn't repeated, as the PGN standard leaves it open; repeat it if such games show up
  return { incMs: ps[ps.length - 1].incMs, bonusMs: 0 };
}

/** Think time of moves[i] (one game's moves from ply 1, in order): the mover's previous clock minus this one, plus the
 *  increment it refunded. Undefined without clocks, and for daily games (no initial clock), which reset each move.
 *  With the time control, a period's own increment counts, and the time a new period adds (shown on the clock after
 *  the move that ends the period, or by some recorders one move later) isn't read as negative thinking. */
export function spentMs(moves: MoveRow[], i: number, initialMs: number | undefined, incMs: number, timeControl?: string): number | undefined {
  const before = beforeMs(moves, i, initialMs);
  if (initialMs === undefined || before === undefined || moves[i].clockMs === undefined) return undefined;
  const move = Math.ceil(moves[i].ply / 2);
  const p = timeControl ? periodAt(timeControl, move) : undefined;
  const ms = before - moves[i].clockMs + (p?.incMs ?? incMs);
  // still negative: time given by the opponent ("+15 seconds"), which says nothing about the thinking
  const real = ms < 0 && timeControl ? ms + (p?.bonusMs || periodAt(timeControl, move - 1)?.bonusMs || 0) : ms;
  return real < 0 ? undefined : real;
}

/** The mover's clock before moves[i]: their previous clock, or the initial one for their first move. */
export const beforeMs = (moves: MoveRow[], i: number, initialMs: number | undefined) => (i >= 2 ? moves[i - 2].clockMs : initialMs);

export const MIN_MOVES = 20; // per group, before the comparison says anything
const ROUTINE_MIN_PLY = 12; // book moves are quick by nature, not routine decisions
/** Fast for the clock you had: under 3% of it, and never more than 2 s counts. */
export const fast = (ms: number, clockBefore: number) => ms < Math.max(2000, 0.03 * clockBefore);

export type ClockGroup = { moves: number; totalMs: number; errors: number; fastErrors: number };
// Time against difficulty (lib/difficulty.ts): hard = a critical moment; easy = an open game past the book where the
// second-best move was within EASY_GAP of the best, so at least two moves would have passed unmarked.
// shortcut: the gap says how much rode on one move, not how hard that move was to see (a queen left hanging is "hard"
// here), and only two engine lines are stored; move to a find-rate at the player's level once a human-move model or more lines are kept
export const EASY_GAP = 10; // win %: the drop from which a move is an inaccuracy (analysis/classify.ts)
export const CELLS = ['hardFast', 'hardSlow', 'easyFast', 'easySlow'] as const;
export type ClockCell = { moves: number; totalMs: number; errors: number };
export type ClockCells = Record<typeof CELLS[number], ClockCell>;
const emptyCells = () => Object.fromEntries(CELLS.map((k) => [k, { moves: 0, totalMs: 0, errors: 0 }])) as ClockCells;
// v: the rules version the totals were worked out with; GameRow.clock with another v is worked out again
export const CLOCK_V = 3;
export type ClockSplit = { v?: number; critical: ClockGroup; routine: ClockGroup; cells: ClockCells };

/** Your own analysed moves with a known think time, split into critical moments (one move clearly best and the game
 *  still open, as in lib/puzzles/critical.ts) and routine ones. An error is a TAGGED class (mistake, blunder, missed
 *  win), the same line the profile's mistake counts use. `moves` may mix games, in any order. */
export function clockSplit(games: GameRow[], moves: MoveRow[]): ClockSplit {
  const empty = (): ClockGroup => ({ moves: 0, totalMs: 0, errors: 0, fastErrors: 0 });
  const out: ClockSplit = { v: CLOCK_V, critical: empty(), routine: empty(), cells: emptyCells() };
  const byGame = new Map<string, MoveRow[]>();
  for (const m of moves) { const l = byGame.get(m.gameId); if (l) l.push(m); else byGame.set(m.gameId, [m]); }
  for (const g of games) {
    const list = byGame.get(g.id)?.sort((a, b) => a.ply - b.ply);
    const initialMs = parseInitialMs(timeControlOf(g));
    if (!list || initialMs === undefined) continue;
    const incMs = incrementMs(timeControlOf(g));
    list.forEach((m, i) => {
      if (m.fen.split(' ')[1] !== g.userColor[0] || !m.cls) return;
      const ms = spentMs(list, i, initialMs, incMs, timeControlOf(g));
      if (ms === undefined) return;
      // escapes from check and recaptures are forced: neither critical nor a routine decision
      const forced = trivial(m, m.bestUci ? list[i - 1] : undefined);
      const open = m.winBefore !== undefined && m.winBefore >= OPEN_MIN && m.winBefore <= OPEN_MAX;
      const critical = m.gap !== undefined && m.gap >= CRITICAL_GAP && open && !!m.bestUci && !forced;
      if (!critical && (m.ply < ROUTINE_MIN_PLY || forced)) return;
      const grp = critical ? out.critical : out.routine;
      const quick = fast(ms, beforeMs(list, i, initialMs)!), error = TAGGED.has(m.cls);
      grp.moves++; grp.totalMs += ms;
      if (error) { grp.errors++; if (quick) grp.fastErrors++; }
      // a decided game, a gap in between or no second line stored (older analysis): neither hard nor easy
      const level = critical ? 'hard' : open && m.gap !== undefined && m.gap < EASY_GAP ? 'easy' : undefined;
      if (!level) return;
      const cell = out.cells[`${level}${quick ? 'Fast' : 'Slow'}`];
      cell.moves++; cell.totalMs += ms;
      if (error) cell.errors++;
    });
  }
  return out;
}

/** One game's totals, kept on the game at analysis; null when it has no clock. */
export const gameClock = (g: GameRow, moves: MoveRow[]): ClockSplit | null =>
  parseInitialMs(timeControlOf(g)) === undefined ? null : clockSplit([g], moves);

/** The totals over these games, from what each game keeps; games analysed before that (or under older rules) are worked out once here. */
export async function clockOf(games: GameRow[]): Promise<ClockSplit> {
  // a null from before a time control was readable (FIDE's "40/5400+30:1800+30") is worked out again too
  const missing = games.filter((g) => g.clock === undefined || (g.clock === null ? parseInitialMs(timeControlOf(g)) !== undefined : g.clock.v !== CLOCK_V || !g.clock.cells));
  if (missing.length) {
    const moves = await db.moves.where('gameId').anyOf(missing.map((g) => g.id)).toArray();
    const byGame = new Map<string, typeof moves>();
    for (const m of moves) { const l = byGame.get(m.gameId); if (l) l.push(m); else byGame.set(m.gameId, [m]); }
    for (const g of missing) g.clock = gameClock(g, byGame.get(g.id) ?? []);
    // derived from the moves, so not an edit: with a new stamp these copies would beat a game changed on another device
    await db.transaction('rw', db.games, async (tx) => { writeAsIs(tx); await db.games.bulkUpdate(missing.map((g) => ({ key: g.id, changes: { clock: g.clock } }))); });
  }
  const sum = (k: 'critical' | 'routine') => games.reduce((a, g) => {
    const x = g.clock?.[k];
    return x ? { moves: a.moves + x.moves, totalMs: a.totalMs + x.totalMs, errors: a.errors + x.errors, fastErrors: a.fastErrors + x.fastErrors } : a;
  }, { moves: 0, totalMs: 0, errors: 0, fastErrors: 0 });
  const cells = emptyCells();
  for (const g of games) for (const k of g.clock ? CELLS : []) {
    const x = g.clock!.cells[k];
    cells[k].moves += x.moves; cells[k].totalMs += x.totalMs; cells[k].errors += x.errors;
  }
  return { v: CLOCK_V, critical: sum('critical'), routine: sum('routine'), cells };
}
