import { TAGS, type Tag } from '@/lib/analysis/tags';
import { db } from '@/lib/db';
import { freshAccuracy } from '@/lib/games';
import { firstImport, ledger, overallRating } from '@/lib/mastery';
import { byGame, gameRates, type Rate } from '@/lib/rates';
import { datedGames, MIN_GAMES, pace, toGoAt, zDrop } from '@/lib/skills';
import { getRating, ratingProvisional } from '@/lib/puzzles/rating';
import { countedOpportunities, countsInStats } from '@/lib/stats';
import { trainingStreak } from '@/lib/plan/progress';
import { getLevel } from '@/lib/settings';
import { loadStarts } from '@/lib/plan/starts';
import { KEY as CYCLE, type CycleSet } from '@/lib/puzzles/cycle';
import { loadCards } from '@/lib/endgames/progress';
import type { AttemptRow, GameRow, OpportunityRow, PuzzleRunRow } from '@/lib/types';

export const MODES: AttemptRow['mode'][] = ['targeted', 'rated', 'theme', 'mistakes', 'critical', 'repertoire', 'judge', 'clock', 'threat', 'compare', 'positional', 'defence', 'deep', 'missed'];
// A pattern's miss rate (per game, as everywhere) is compared over the two periods when it came up in MIN_GAMES games in
// each, else over its last this-many games with it against the as-many before; 15 points on 8 games is well within chance.
export const LAST_GAMES = MIN_GAMES;
// The ledger's 10% (lib/skills.ts Z_90), spent on the whole report: every pattern compared is tested both ways, so
// unadjusted, five patterns of pure noise would name one two weeks in three.
export const ALPHA = 0.1;

/** The chance of a standard normal above `z` (z >= 0; Abramowitz-Stegun 7.1.26, off by under 1e-7). */
export function upperTail(z: number): number {
  const x = z / Math.SQRT2, t = 1 / (1 + 0.3275911 * x);
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  return (poly * Math.exp(-x * x)) / 2;
}

/**
 * The changes clear at ALPHA for the report as a whole: Holm's step-down over two one-sided tests per pattern (only the
 * observed direction can be small), with the ledger's z (lib/skills.ts zDrop). Each `z`: the drop in standard errors.
 */
export function holm(z: number[], alpha = ALPHA): boolean[] {
  const m = 2 * z.length, out = z.map(() => false);
  const order = z.map((v, i) => [upperTail(Math.abs(v)), i]).sort((a, b) => a[0] - b[0]);
  for (const [k, [p, i]] of order.entries()) { if (p > alpha / (m - k)) break; out[i] = true; }
  return out;
}

/** week: the last 7 days against the 7 before; month: this month so far against as many days from the start of the month before. */
export type Span = 'week' | 'month';
export const SPANS: Span[] = ['week', 'month'];
/**
 * [previous start, previous end, this start, end): local midnights; the end is tomorrow's, so today counts. The month
 * before is cut to as many days as this month has had (the 5th: 1-5 October against 1-5 November), so the first days
 * of a month don't read as a collapse; a shorter month before ends at its own end.
 */
function bounds(now: number, span: Span): [number, number, number, number] {
  const d = new Date(now), y = d.getFullYear(), m = d.getMonth(), day = d.getDate();
  const end = new Date(y, m, day + 1).getTime();
  if (span === 'week') {
    const s1 = new Date(y, m, day - 6).getTime();
    return [new Date(y, m, day - 13).getTime(), s1, s1, end];
  }
  const s1 = new Date(y, m, 1).getTime();
  return [new Date(y, m - 1, 1).getTime(), Math.min(new Date(y, m - 1, day + 1).getTime(), s1), s1, end];
}

export type Week = {
  start: number; end: number; // local midnight; end is exclusive
  games: number /* analysed: imported in the period (importedAt), whenever played */; played: number /* played in the period (the game's date) */;
  accuracy?: number /* mean over the analysed games that have one */;
  attempts: Record<AttemptRow['mode'], number>;
  runs: number /* puzzles in speed runs */; cycle: number /* puzzles in Repeat a set */; endgames: number /* syllabus positions played */;
  tries: number /* every puzzle: attempts, speed runs and Repeat a set */; solved: number;
};
export type PatternMove = { tag: Tag; before: Rate; after: Rate; delta: number /* miss share, after minus before */;
  by: 'period' | 'games' /* games: too few in the periods, so its last LAST_GAMES games with it against the as-many before */ };
export type Report = {
  span: Span; week: Week; prev: Week; // `week` is the current period, a month in the month view
  rating: number; ratingChange?: number; // undefined: no rated attempt this week, or nothing to compare it with
  provisional?: boolean; // W27: the puzzle rating has fewer than PROVISIONAL_N rated attempts behind it
  patterns: PatternMove[] /* only changes clear for the report as a whole (holm) */; compared: number /* patterns with enough games to compare */;
  streak?: number /* undefined at the strong level, as on the plan */;
  fixed: number; judged: number; // the profile ledger's count: fixed patterns of its rows
  toCompare?: number /* none compared yet: about this many of your games until the first can be, as the ledger says it (toGoAt) */;
};

export type ReportInput = { games: GameRow[]; attempts: AttemptRow[]; opps: OpportunityRow[]; stamps: number[]; rating: number;
  imported: number /* the first import (firstImport), when training began */; planned?: Partial<Record<Tag, number>> /* loadStarts */;
  runs?: PuzzleRunRow[]; cycle?: CycleSet | null; endgames?: number[] /* each syllabus position's last review */;
  recent?: string[] /* the counted analysed games' ids, newest first: the fallback pattern comparison */;
  strong?: boolean /* the strong level: no daily streak */ };

/** The last 7 calendar days (today included) against the 7 before, or this month against the last. Pure: everything comes in `input`. */
export function buildReport({ games, attempts, opps, stamps, rating, imported, planned, runs = [], cycle, endgames = [], recent = [], strong }: ReportInput, now: number, span: Span = 'week'): Report {
  const [s0, p1, s1, s2] = bounds(now, span);
  const inside = (a: number, b: number) => (ms: number) => ms >= a && ms < b;

  const week = (a: number, b: number): Week => {
    const at = inside(a, b);
    // counted by import, so a stack of over-the-board games entered today shows today; the patterns stay on game dates
    const done = games.filter((g) => g.analysis === 'done'), gs = done.filter((g) => at(g.importedAt));
    const accs = gs.map((g) => g.accuracy?.[g.userColor]).filter((x): x is number => x !== undefined);
    const all = attempts.filter((x) => at(x.at));
    const tries = all.filter((x) => x.mode !== 'judge' && x.mode !== 'compare'); // calibration answers and two-way picks, not puzzles: kept out of totals and solve rate
    const rs = runs.filter((r) => at(r.at)); // a run is stored when it ends
    // shortcut: a cycle keeps no time per puzzle, so all of it counts on the day it finished (or last changed); store per-day counts if weeks must split
    const cs = [...(cycle?.past ?? []), ...(cycle?.cycles ?? [])].filter((c) => at(c.finishedAt ?? cycle!.at ?? c.startedAt));
    const sum = (xs: number[]) => xs.reduce((x, y) => x + y, 0);
    const run = sum(rs.map((r) => r.solves.length + r.misses)), cyc = sum(cs.map((c) => c.done));
    return {
      start: a, end: b, games: gs.length, played: done.filter((g) => !g.undated && at(g.date)).length,
      accuracy: accs.length ? sum(accs) / accs.length : undefined,
      attempts: Object.fromEntries(MODES.map((m) => [m, all.filter((x) => x.mode === m).length])) as Week['attempts'],
      runs: run, cycle: cyc,
      // shortcut: a position keeps only its last review, so one played in both weeks counts in the later one only
      endgames: endgames.filter(at).length,
      tries: tries.length + run + cyc, solved: tries.filter((x) => x.solved).length + sum(rs.map((r) => r.solves.length)) + sum(cs.map((c) => c.solved)),
    };
  };

  // rating change: what this week's puzzles moved. Not the end against the start: your first import may lift the rating in between (lib/import/calibrate.ts)
  const rated = attempts.filter((a) => a.ratingAfter !== undefined).sort((a, b) => a.at - b.at);
  const thisWeek = rated.filter((a) => inside(s1, s2)(a.at));
  const moved = thisWeek.reduce((sum, a) => sum + a.ratingAfter! - (a.ratingBefore ?? a.ratingAfter!), 0);

  // per pattern: the two periods when both have MIN_GAMES games with it, else its last games (a few slow games a month)
  const a = gameRates(opps.filter((o) => !o.undated && inside(s1, s2)(o.date))), b = gameRates(opps.filter((o) => !o.undated && inside(s0, p1)(o.date)));
  const order = new Map(recent.map((id, i) => [id, i]));
  const lastGames = byGame(opps.filter((o) => order.has(o.gameId))).sort((x, y) => order.get(x.gameId)! - order.get(y.gameId)!);
  const share = (r: Rate) => r.missed / r.available;
  const move = (tag: Tag, before: Rate, after: Rate, by: PatternMove['by']): PatternMove => ({ tag, before, after, delta: share(after) - share(before), by });
  const compared = TAGS.flatMap((tag): PatternMove[] => {
    if (a[tag].available >= MIN_GAMES && b[tag].available >= MIN_GAMES) return [move(tag, b[tag], a[tag], 'period')];
    const gs = lastGames.filter((g) => g.available.includes(tag));
    if (gs.length < 2 * LAST_GAMES) return [];
    const count = (xs: OpportunityRow[]): Rate => ({ missed: xs.filter((g) => g.missed.includes(tag)).length, available: xs.length });
    return [move(tag, count(gs.slice(LAST_GAMES, 2 * LAST_GAMES)), count(gs.slice(0, LAST_GAMES)), 'games')];
  });
  const clear = holm(compared.map((p) => zDrop(p.before, p.after)));
  const patterns = compared.filter((_, i) => clear[i])
    .sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta))
    .slice(0, 2);

  const rows = ledger(attempts, opps, overallRating(attempts), imported, planned);
  // W11: with none compared, the pattern nearest its 2 * LAST_GAMES games, in your games at your pace with it
  const dated = compared.length ? [] : datedGames(opps);
  const toGo = compared.length ? [] : TAGS.flatMap((tag) => {
    const to = toGoAt(2 * LAST_GAMES - lastGames.filter((g) => g.available.includes(tag)).length, pace(dated, tag, now));
    return to ? [to.mine] : [];
  });
  return {
    span, week: week(s1, s2), prev: week(s0, p1),
    rating, ratingChange: thisWeek.length ? moved : undefined,
    patterns, compared: compared.length, fixed: rows.filter((r) => r.judgement === 'fixed').length, judged: rows.length,
    streak: strong ? undefined : trainingStreak(stamps, now),
    ...(toGo.length ? { toCompare: Math.min(...toGo) } : {}),
  };
}

export async function loadReport(now = Date.now(), span: Span = 'week'): Promise<Report> {
  const [from] = bounds(now, span);
  const [attempts, opps, stamps, rating, counts, done, planned, runs, cycle, cards, level] = await Promise.all([    db.puzzleAttempts.toArray(),
    countedOpportunities(),
    Promise.all([db.puzzleAttempts, db.memoryRuns, db.puzzleRuns, db.blindfoldRuns].map((t) => t.orderBy('at').keys() as Promise<number[]>)),
    getRating(),
    countsInStats(),
    db.games.where('analysis').equals('done').toArray().then(freshAccuracy), // the first import, as the profile reads it, and the games by import or date
    loadStarts(),
    db.puzzleRuns.where('at').aboveOrEqual(from).toArray(),
    db.settings.get(CYCLE).then((r) => (Array.isArray((r?.value as CycleSet | undefined)?.cycles) ? (r!.value as CycleSet) : null)),
    loadCards(),
    getLevel(),
  ]);
  // W7, as on the profile: a game waiting for your own review counts once analysed; only its own verdicts wait
  const endgames = Object.values(cards).flatMap((c) => (c.last_review ? [c.last_review] : []));
  const recent = done.filter((g) => counts(g) && !g.undated).sort((x, y) => y.date - x.date).map((g) => g.id);
  return { ...buildReport({ games: done.filter(counts), attempts, opps, stamps: stamps.flat(), rating: rating.rating, imported: firstImport(done), planned, runs, cycle, endgames, recent, strong: level === 'strong' }, now, span),
    provisional: ratingProvisional(rating.n) };
}
