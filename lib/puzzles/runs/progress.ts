import { dayKey } from '@/lib/plan/day';
import type { PuzzleRunRow } from '@/lib/types';

type Mode = PuzzleRunRow['mode'];
const WEEK = 7 * 864e5;

/** One mode's best score per local day, oldest first, with how many runs that day had. */
export function dailyBests(runs: PuzzleRunRow[], mode: Mode): { day: string; best: number; runs: number }[] {
  const days = new Map<string, { best: number; runs: number }>();
  for (const r of runs) {
    if (r.mode !== mode) continue;
    const k = dayKey(r.at), d = days.get(k);
    days.set(k, d ? { best: Math.max(d.best, r.score), runs: d.runs + 1 } : { best: r.score, runs: 1 });
  }
  return [...days].sort((a, b) => a[0].localeCompare(b[0])).map(([day, d]) => ({ day, ...d }));
}

/**
 * A mode's personal best, and the average score over the last 7 days against the average of the runs before them
 * (delta; undefined without runs on both sides). avg is undefined when no run fell in the last 7 days.
 */
export function runTrend(runs: PuzzleRunRow[], mode: Mode, now: number): { best?: number; avg?: number; delta?: number } {
  const own = runs.filter((r) => r.mode === mode);
  const mean = (rs: PuzzleRunRow[]) => (rs.length ? rs.reduce((s, r) => s + r.score, 0) / rs.length : undefined);
  const week = mean(own.filter((r) => r.at > now - WEEK)), before = mean(own.filter((r) => r.at <= now - WEEK));
  const round = (x?: number) => (x === undefined ? undefined : Math.round(x * 10) / 10);
  return {
    best: own.length ? Math.max(...own.map((r) => r.score)) : undefined,
    avg: round(week),
    delta: week !== undefined && before !== undefined ? round(week - before) : undefined,
  };
}
