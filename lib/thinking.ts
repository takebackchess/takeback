// The thinking drills on the profile: each drill's score over the last 30 days against the 30 before.
import type { AttemptRow } from '@/lib/types';
import { threatProgress } from '@/lib/puzzles/threat';
import { positionalProgress } from '@/lib/puzzles/positional';
import { defenceProgress } from '@/lib/puzzles/defence';
import { deepProgress } from '@/lib/puzzles/deep';
import { stateOf, type Cards } from '@/lib/endgames/progress';
import { SYLLABUS, type Position } from '@/lib/endgames/syllabus';

export const WINDOW_MS = 30 * 864e5;
export const MIN_CHANGE = 5; // attempts each window needs before a change is shown

export const DRILLS = ['threat', 'positional', 'defence', 'deep', 'clock', 'compare'] as const;
export type Drill = (typeof DRILLS)[number];
export type Window = { n: number; pct: number /* whole percent, as shown */ };
export type ThinkingRow = { drill: Drill; total: number; recent: Window; before: Window; change?: 'up' | 'down' | 'same' };

// The drills' own progress helpers split at a week (deep: 30 days) before `now`; with now = Infinity every attempt
// falls in `before`, so they score a whole list the drill's own way.
const all = Infinity;
// clock and compare keep no progress helper: solved, or not
const solvedShare = (xs: AttemptRow[], mode: AttemptRow['mode']): Window => {
  const mine = xs.filter((a) => a.mode === mode);
  return { n: mine.length, pct: mine.length ? Math.round((100 * mine.filter((a) => a.solved).length) / mine.length) : 0 };
};
// The clock drill before finding 418 (its attempts carry `budgetMs`) set harder positions on a shorter clock.
const oldClock = (a: AttemptRow) => a.mode === 'clock' && a.budgetMs !== undefined;
const SCORE: Record<Drill, (xs: AttemptRow[]) => Window> = {
  threat: (xs) => { const s = threatProgress(xs, all).before; return { n: s.n, pct: s.foundPct }; },
  positional: (xs) => { const s = positionalProgress(xs, all).before; return { n: s.n, pct: s.creditPct }; },
  defence: (xs) => { const s = defenceProgress(xs, all).before; return { n: s.n, pct: s.heldPct }; },
  deep: (xs) => { const s = deepProgress(xs, all).before; return { n: s.n, pct: Math.round(100 * s.pct) }; },
  clock: (xs) => solvedShare(xs, 'clock'),
  compare: (xs) => solvedShare(xs, 'compare'),
};

/** One row per drill with attempts, in DRILLS order; `change` only when both windows have MIN_CHANGE attempts. */
export function thinkingRows(attempts: AttemptRow[], now: number): ThinkingRow[] {
  const recent = attempts.filter((a) => now - a.at < WINDOW_MS);
  const before = attempts.filter((a) => now - a.at >= WINDOW_MS && now - a.at < 2 * WINDOW_MS);
  return DRILLS.flatMap((drill) => {
    const total = SCORE[drill](attempts).n;
    if (!total) return [];
    const r = SCORE[drill](recent), b = SCORE[drill](before);
    const mixed = drill === 'clock' && [...recent, ...before].some(oldClock); // two different drills: no comparing
    const change = !mixed && r.n >= MIN_CHANGE && b.n >= MIN_CHANGE ? (r.pct > b.pct ? 'up' : r.pct < b.pct ? 'down' : 'same') : undefined;
    return [{ drill, total, recent: r, before: b, change }];
  });
}

/** Syllabus positions started and learned (as the endgames page counts them); undefined before the first one. */
export function endgameLearned(cards: Cards, now: number, list: Position[] = SYLLABUS): { started: number; learned: number; total: number } | undefined {
  const started = list.filter((p) => cards[p.id]).length;
  if (!started) return undefined;
  return { started, learned: list.filter((p) => stateOf(cards[p.id], now) === 'learned').length, total: list.length };
}

// Modes left out of the board-against-calculation split: no calculation mode there, or not comparable with untimed
// solving (the clock trainer, threat guesses, two-move comparisons, engine-graded positions).
const NOT_CALC = new Set<AttemptRow['mode']>(['judge', 'repertoire', 'clock', 'threat', 'compare', 'positional', 'defence', 'deep']);

/** Puzzle solve rates with the board against calculation mode. Every board attempt counts: lib/skills.ts's version
 *  counted board solves only from the first calculated one on, so board solves made before showed as 0. */
export function calcSplit(attempts: AttemptRow[]): { board: { solved: number; n: number }; calc: { solved: number; n: number } } {
  const out = { board: { solved: 0, n: 0 }, calc: { solved: 0, n: 0 } };
  for (const a of attempts) {
    if (NOT_CALC.has(a.mode)) continue;
    const s = a.calc ? out.calc : out.board;
    s.n++;
    if (a.solved) s.solved++;
  }
  return out;
}
