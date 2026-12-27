import { parseInitialMs, TAGGED, timeControlOf } from '@/lib/analysis/tags';
import { beforeMs, fast, incrementMs, spentMs } from '@/lib/clock';
import { db } from '@/lib/db';
import { dueFirst, loadTimetable } from '@/lib/puzzles/again';
import { OPEN_MAX, OPEN_MIN, trivial } from '@/lib/puzzles/critical';
import { heldBack } from '@/lib/review/self';
import { countsInStats } from '@/lib/stats';
import type { AttemptRow, GameRow, MoveRow } from '@/lib/types';

// Clock trainer: your own positions where you thought longest or were short of time, played again against a clock
// set from that game's time control.
export const BUDGET_MIN_MS = 5000;
export const BUDGET_MAX_MS = 60_000;
const LONG_SHARE = 0.1; // the longest 10% of your thinks in a game
const LOW_CLOCK = 0.1; // under 10% of the starting clock left: time trouble
const MIN_PLY = 12; // book moves are quick by nature (as in lib/clock.ts)
export const SESSION = 20;
export const WEEK_MS = 7 * 864e5;

/** Time for one move: base / 40 (an even share of the starting clock over 40 moves) plus the increment, clamped to
 *  5–60 s. 3+0 → 5 s, 5+3 → 10.5 s, 10+0 → 15 s, 15+10 → 32.5 s, 90+30 → 60 s. Undefined with no starting clock (daily). */
export function budgetMs(timeControl?: string): number | undefined {
  const base = parseInitialMs(timeControl);
  return base === undefined ? undefined : Math.min(BUDGET_MAX_MS, Math.max(BUDGET_MIN_MS, base / 40 + incrementMs(timeControl)));
}

export type ClockPosition = { id: string; gameId: string; ply: number; fen: string; bestUci: string; budgetMs: number;
  spentMs: number; lowClock: boolean; wrong: boolean; date: number };

/** Your moves (after the book) where the think was in the game's longest 10% or your clock was under 10% of the start,
 *  a move that held existed (best move known, the game still open: in a won position almost any move holds) and the move wasn't forced. Errors first, then the
 *  longest thinks for the budget, then newest. `moves` may mix games, in any order. */
export function clockPositions(games: GameRow[], moves: MoveRow[], skip: Set<string> = new Set()): ClockPosition[] {
  const byGame = new Map<string, MoveRow[]>();
  for (const m of moves) { const l = byGame.get(m.gameId); if (l) l.push(m); else byGame.set(m.gameId, [m]); }
  const out: ClockPosition[] = [];
  for (const g of games) {
    const list = byGame.get(g.id)?.sort((a, b) => a.ply - b.ply);
    const initialMs = parseInitialMs(timeControlOf(g));
    const budget = budgetMs(timeControlOf(g));
    if (!list || initialMs === undefined || budget === undefined) continue;
    const incMs = incrementMs(timeControlOf(g));
    const mine = list.flatMap((m, i) => {
      const ms = m.fen.split(' ')[1] === g.userColor[0] && m.ply >= MIN_PLY ? spentMs(list, i, initialMs, incMs, timeControlOf(g)) : undefined;
      return ms === undefined ? [] : [{ m, i, ms, before: beforeMs(list, i, initialMs)! }];
    });
    const sorted = mine.map((x) => x.ms).sort((a, b) => b - a);
    const cut = sorted[Math.max(0, Math.ceil(sorted.length * LONG_SHARE) - 1)];
    for (const { m, i, ms, before } of mine) {
      const long = ms >= cut && !fast(ms, before); // a game of quick moves has no long think
      const lowClock = before < LOW_CLOCK * initialMs;
      const id = `${g.id}:${m.ply}`;
      if (!(long || lowClock) || !m.bestUci || !m.cls || m.winBefore === undefined || m.winBefore < OPEN_MIN || m.winBefore > OPEN_MAX || skip.has(id)) continue;
      if (trivial(m, list[i - 1])) continue;
      out.push({ id, gameId: g.id, ply: m.ply, fen: m.fen, bestUci: m.bestUci, budgetMs: budget, spentMs: ms, lowClock,
        wrong: m.uci !== m.bestUci && TAGGED.has(m.cls), date: g.date });
    }
  }
  return out.sort((a, b) => Number(b.wrong) - Number(a.wrong) || b.spentMs / b.budgetMs - a.spentMs / a.budgetMs || b.date - a.date);
}

/** Positions to drill now (not solved here in the last 30 days), and the clock attempts so far. Held-back games and
 *  speeds left out of stats are skipped. */
export async function loadClock(now = Date.now()): Promise<{ list: ClockPosition[]; attempts: AttemptRow[] }> {
  const [held, counts] = await Promise.all([heldBack(), countsInStats()]);
  // shortcut: only the newest 200 timed games are read, like the judge; page through if a library outgrows it
  const games = (await db.games.where('analysis').equals('done').reverse().sortBy('date'))
    .filter((g) => !held.has(g.id) && counts(g) && budgetMs(timeControlOf(g)) !== undefined).slice(0, 200);
  const [moves, { rest, due, attempts }] = await Promise.all([
    db.moves.where('gameId').anyOf(games.map((g) => g.id)).toArray(),
    loadTimetable('clock', now),
  ]);
  return { list: dueFirst(clockPositions(games, moves, rest), due).slice(0, SESSION), attempts };
}

export type ClockStats = { n: number; solvedPct: number; usedPct: number /* mean share of the budget used */ };

/** Clock attempts of the last 7 days against those before. */
export function clockProgress(attempts: AttemptRow[], now = Date.now()): { recent: ClockStats; before: ClockStats } {
  const stats = (xs: AttemptRow[]): ClockStats => {
    const n = xs.length;
    const mean = (f: (a: AttemptRow) => number) => (n ? Math.round((100 * xs.reduce((s, a) => s + f(a), 0)) / n) : 0);
    return { n, solvedPct: mean((a) => +a.solved), usedPct: mean((a) => Math.min(1, a.timeMs / (a.budgetMs ?? a.timeMs))) };
  };
  const clock = attempts.filter((a) => a.mode === 'clock');
  return { recent: stats(clock.filter((a) => now - a.at < WEEK_MS)), before: stats(clock.filter((a) => now - a.at >= WEEK_MS)) };
}
