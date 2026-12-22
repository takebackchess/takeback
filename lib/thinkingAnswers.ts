// The thinking page's answers: which plain sentence your numbers allow, a question at a time. Pure, so every sentence
// can be tested against its numbers. A share is called more or less than a line only when its 80% range (lib/rates.ts
// wilson) lies wholly on that side of it; a difference between two shares needs the ledger's one-sided test. "About
// half" and "about the same" are claims too: they need a range that is narrow and close; a wide one is "too few to say".
import { MIN_MOVES, type ClockCells, type ClockGroup } from '@/lib/clock';
import type { Kind } from '@/lib/puzzles/candidates';
import { wilson } from '@/lib/rates';
import { Z_90, zDrop } from '@/lib/skills';
import type { Drill, ThinkingRow } from '@/lib/thinking';
import type { AttemptRow } from '@/lib/types';

const rate = (missed: number, available: number) => ({ missed, available });
const NEAR_HALF = 0.15; // "about half": the whole range within 35% to 65%, from about 20 tries
const NEAR = 0.1; // two shares "about the same": no more than ten points apart, the margin included
const NEAR_TIME = Math.log(1.2); // two average times: no more than a fifth apart, the margin included
type Side = 'most' | 'half' | 'few' | 'unsure';
/** Whether `n` of `of` is about half, clearly over it, clearly under it, or too few to say. */
export function side(n: number, of: number): Side {
  const [lo, hi] = wilson(rate(n, of));
  return lo >= 0.5 - NEAR_HALF && hi <= 0.5 + NEAR_HALF ? 'half' : lo > 0.5 ? 'most' : hi < 0.5 ? 'few' : 'unsure';
}
type Share = ReturnType<typeof rate>;
/** Share `a` against share `b`: about the same, clearly more, clearly less, or too few to say. */
function against(a: Share, b: Share): 'same' | 'more' | 'less' | 'unsure' {
  const p = a.missed / a.available, q = b.missed / b.available;
  const margin = Z_90 * Math.sqrt((p * (1 - p)) / a.available + (q * (1 - q)) / b.available), z = zDrop(a, b);
  return Math.abs(p - q) + margin <= NEAR ? 'same' : z >= Z_90 ? 'more' : z <= -Z_90 ? 'less' : 'unsure';
}

/** Do you rush the moves that matter? `share`: how many of them you played fast; `fast`/`slow`: how often those, and the
 *  ones you took time on, went wrong. costs: fast ones go wrong clearly more often. seldom: clearly under a quarter
 *  were fast. less: fast ones go wrong clearly less often. even: about as often. unclear: too few to say which. some: too
 *  few of one kind to compare at all. */
export type Rush = { v: 'few'; n: number; need: number } | { v: 'costs' | 'seldom' | 'less' | 'even' | 'unclear' | 'some'; n: number; share: number; fast?: number; slow?: number };
export function rushAnswer({ hardFast: f, hardSlow: s }: Pick<ClockCells, 'hardFast' | 'hardSlow'>): Rush {
  const n = f.moves + s.moves;
  if (n < MIN_MOVES) return { v: 'few', n, need: MIN_MOVES };
  const err = (c: typeof f) => (c.moves >= MIN_MOVES ? c.errors / c.moves : undefined);
  const out = { n, share: f.moves / n, fast: err(f), slow: err(s) };
  const fast = out.fast === undefined || out.slow === undefined ? undefined : against(rate(f.errors, f.moves), rate(s.errors, s.moves));
  if (fast === 'more') return { v: 'costs', ...out };
  if (wilson(rate(f.moves, n))[1] < 0.25) return { v: 'seldom', ...out };
  return { v: !fast ? 'some' : fast === 'same' ? 'even' : fast === 'less' ? 'less' : 'unclear', ...out };
}

/** Where does your clock go? `matter`/`rest`: average ms on critical moves and on the others. Only averages are kept, not
 *  each move's time; think times spread about as wide as their mean, so an average of n moves is off by about 1/√n of
 *  itself, and a ratio of two counts as a difference past that at 90%. `easy`: the share of the counted clock that went to
 *  long thinks in easy positions, named from half up. */
export type Clock = { v: 'few'; n: number; need: number } | { v: 'more' | 'less' | 'same' | 'unsure'; matter: number; rest: number; easy?: number };
export const EASY_SHARE = 1 / 2;
export function clockAnswer(critical: ClockGroup, routine: ClockGroup, lingered?: number): Clock {
  const n = Math.min(critical.moves, routine.moves);
  if (n < MIN_MOVES) return { v: 'few', n, need: MIN_MOVES };
  const matter = critical.totalMs / critical.moves, rest = routine.totalMs / routine.moves;
  const d = Math.log(Math.max(1, matter) / Math.max(1, rest)), clear = Z_90 * Math.sqrt(1 / critical.moves + 1 / routine.moves);
  return { v: Math.abs(d) + clear <= NEAR_TIME ? 'same' : d >= clear ? 'more' : d <= -clear ? 'less' : 'unsure', matter, rest, ...(lingered !== undefined && lingered >= EASY_SHARE ? { easy: lingered } : {}) };
}

export const LINES = 50; // your newest lines: how far you see now, not a year ago
export const MIN_LINES = 20, MIN_AT = 10; // lines before an answer, and lines that long before a move of theirs counts
/** Of the lines with at least `move` of your moves, in how many you found all of them up to that one. */
export type Step = { move: number; found: number; n: number };
/** How far ahead do you see? `depth`: the moves in a row you clearly find more often than not. next: 'few' you clearly
 *  miss by the next one, 'half' you find it about half the time, 'unsure' too few to say, undefined: no longer line played enough. `train`: the
 *  length of puzzle to practise, the first move count not yet yours. */
export type Depth = { v: 'few'; n: number; need: number; steps: Step[] } | { v: 'depth'; n: number; depth: number; next?: Exclude<Side, 'most'>; train: 2 | 3 | 4 | 5; steps: Step[] };
export function depthAnswer(attempts: AttemptRow[]): Depth {
  const lines = attempts.filter((a) => a.depth !== undefined && a.of !== undefined && a.of >= 2).sort((a, b) => b.at - a.at).slice(0, LINES);
  const steps: Step[] = [];
  for (let move = 1; ; move++) {
    const long = lines.filter((a) => a.of! >= move);
    if (long.length < MIN_AT) break;
    steps.push({ move, found: long.filter((a) => a.depth! >= move).length, n: long.length });
  }
  if (lines.length < MIN_LINES) return { v: 'few', n: lines.length, need: MIN_LINES, steps };
  const at = steps.findIndex((s) => side(s.found, s.n) !== 'most'), depth = at < 0 ? steps.length : at;
  const next = at < 0 ? undefined : side(steps[at].found, steps[at].n) as Exclude<Side, 'most'>;
  return { v: 'depth', n: lines.length, depth, next, train: Math.min(5, Math.max(2, depth + 1)) as 2 | 3 | 4 | 5, steps };
}

/** Is the best move among those you consider? Over the puzzles where you listed moves first and the engine could judge
 *  the list. `kind`: the sort of good move left off most, once it was three times and more than any other. */
export type Cands = { v: 'few'; n: number; need: number } | { v: 'most' | 'half' | 'few_listed' | 'unsure'; n: number; share: number; kind?: Kind };
export function candsAnswer({ judged, listed, kinds }: { judged: number; listed: number; kinds: [Kind, number][] }): Cands {
  if (judged < MIN_AT) return { v: 'few', n: judged, need: MIN_AT };
  const s = side(listed, judged), [a, b] = kinds;
  return { v: s === 'few' ? 'few_listed' : s, n: judged, share: listed / judged, ...(a && a[1] >= 3 && a[1] > (b?.[1] ?? 0) ? { kind: a[0] } : {}) };
}

/** Can you calculate without moving the pieces? Solve rates with the board and in calculation mode. */
export type Calc = { v: 'few'; n: number; need: number } | { v: 'cost' | 'same' | 'better' | 'unsure'; board: number; calc: number };
type Solved = { solved: number; n: number };
export function calcAnswer({ board, calc }: { board: Solved; calc: Solved }): Calc {
  const n = Math.min(board.n, calc.n);
  if (n < MIN_MOVES) return { v: 'few', n, need: MIN_MOVES };
  const c = against(rate(calc.n - calc.solved, calc.n), rate(board.n - board.solved, board.n));
  return { v: c === 'more' ? 'cost' : c === 'less' ? 'better' : c, board: board.solved / board.n, calc: calc.solved / calc.n };
}

/** Do you notice your own mistakes? The mistakes you marked yourself before the engine showed them. */
export type Self = { v: 'few'; n: number; need: number } | { v: 'most' | 'half' | 'few_found' | 'unsure'; found: number; of: number };
export function selfAnswer({ found, missed }: { found: number; missed: number }): Self {
  const of = found + missed;
  if (of < MIN_AT) return { v: 'few', n: of, need: MIN_AT };
  const s = side(found, of);
  return { v: s === 'few' ? 'few_found' : s, found, of };
}

// six drills, each read both ways: 90% confidence that none of them moved by chance alone (0.1 / 12 one-sided)
const Z_DRILLS = 2.39;
/** Are the thinking drills getting better? The last 30 days against the 30 before, in the drills with MIN_AT tries in
 *  both. A score is a share of what could be had, so the two-share test errs on the side of saying nothing. */
export type Drills = { v: 'none' | 'few' | 'flat' } | { v: 'moved'; up: Drill[]; down: Drill[] };
export function drillsAnswer(rows: ThinkingRow[]): Drills {
  if (!rows.length) return { v: 'none' };
  const both = rows.filter((r) => r.recent.n >= MIN_AT && r.before.n >= MIN_AT);
  if (!both.length) return { v: 'few' };
  const z = (r: ThinkingRow) => zDrop(rate(r.before.n * (1 - r.before.pct / 100), r.before.n), rate(r.recent.n * (1 - r.recent.pct / 100), r.recent.n));
  const up = both.filter((r) => z(r) >= Z_DRILLS).map((r) => r.drill), down = both.filter((r) => z(r) <= -Z_DRILLS).map((r) => r.drill);
  return up.length + down.length ? { v: 'moved', up, down } : { v: 'flat' };
}
