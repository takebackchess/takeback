import type { AttemptRow } from '@/lib/types';
import type { DueCounts } from './due';
import type { PlanItem } from './plan';

type Kind = PlanItem['kind'];

// The attempt modes that pace each puzzle item; memory runs, self-reviews, prep and opening checks keep no duration, so those use the
// default. The review queue is paced by its own kinds (DUE_PACE).
const MODE: Partial<Record<Kind, AttemptRow['mode'][]>> = { targeted: ['targeted'], rated: ['rated'], repertoire: ['repertoire'],
  threat: ['threat'], positional: ['positional'], defence: ['defence'], deep: ['deep'], clock: ['clock'] };
/** Time per unit of a target when there is no history to go on. */
export const DEFAULT_MS: Record<Kind, number> = { targeted: 60_000, rated: 60_000, review: 75_000, repertoire: 30_000 /* one line */,
  selfreview: 600_000 /* one game, move by move */, prep: 600_000 /* one sheet, read through */, check: 300_000 /* one game's opening */,
  memory: 180_000, threat: 45_000, positional: 90_000, defence: 90_000, clock: 45_000, deep: 720_000 /* one exercise, written out */ };
/** V18: a classical or correspondence game reviewed yourself takes far longer than a rapid one: about a minute a move
 *  (`plies`: the game's half-moves, 0 when unknown: 40 minutes), never under 20 or over 60 minutes. */
export const LONG_SELF_MS = 40 * 60_000;
export const longSelfMs = (plies: number) =>
  plies > 0 ? Math.min(60, Math.max(20, Math.ceil(plies / 2))) * 60_000 : LONG_SELF_MS;
/** W3: with an event close or on, a long game's self-review is a first pass of this long. */
export const FIRST_PASS_MS = 15 * 60_000;
// Each kind in the review queue: the attempt mode that paces it, and its default. Play-outs and endgame positions keep
// no duration (each is a few minutes of play).
// (missed drills: one item opens the drill, for a few positions)
const DUE_PACE: Record<Exclude<keyof DueCounts, 'pending'>, [AttemptRow['mode'] | undefined, number]> = {
  cards: ['mistakes', 75_000], lines: ['repertoire', 30_000], critical: ['critical', 120_000], missed: ['missed', 60_000], drills: [undefined, 180_000], playouts: [undefined, 180_000], endgames: [undefined, 180_000] };
const RECENT = 20; // the newest attempts per mode that set its pace
const MIN_SAMPLES = 3; // fewer than this and the default is the better guess

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Time per unit of each kind: the median timeMs of the newest attempts in its modes, else the default. The review
 *  row's is each due kind's pace weighted by how many of it are due (`mix`); with none due, a mistake card's. */
export function paceMs(attempts: AttemptRow[], mix?: Partial<DueCounts>): Record<Kind, number> {
  const of = (mode: AttemptRow['mode'], fallback: number) => {
    const times = attempts.filter((a) => a.mode === mode && a.timeMs > 0).sort((a, b) => b.at - a.at).slice(0, RECENT).map((a) => a.timeMs);
    return times.length >= MIN_SAMPLES ? median(times) : fallback;
  };
  const pace = { ...DEFAULT_MS };
  for (const kind of Object.keys(MODE) as Kind[]) pace[kind] = of(MODE[kind]![0], DEFAULT_MS[kind]);
  const due = Object.entries(DUE_PACE).map(([k, [mode, ms]]) => [mix?.[k as keyof DueCounts] ?? 0, mode ? of(mode, ms) : ms]);
  const n = due.reduce((s, [c]) => s + c, 0);
  pace.review = n ? due.reduce((s, [c, ms]) => s + c * ms, 0) / n : of('mistakes', DUE_PACE.cards[1]);
  return pace;
}

/** Whole minutes left on each item (0 once it is done, else at least 1), and their sum, so the rows add up to the total. */
export function sessionEstimate(items: PlanItem[], done: Record<Kind, number>, pace: Record<Kind, number>) {
  const left = Object.fromEntries(items.map((i) => {
    const ms = Math.max(0, i.target - done[i.kind]) * pace[i.kind];
    return [i.kind, ms > 0 ? Math.max(1, Math.round(ms / 60_000)) : 0];
  })) as Partial<Record<Kind, number>>;
  return { left, total: items.reduce((n, i) => n + (left[i.kind] ?? 0), 0) };
}

/** T19: sizes a plan to `ms`. `items` come most valuable first; from the least valuable up, each row is shrunk, or
 *  dropped once it would reach zero, until the rest fits. The first row, the due-today row and the repertoire row always
 *  keep one unit (a queue piles up when skipped, so it never vanishes for a day), and so does the opening check between
 *  rounds (the next round won't wait); `fixed` rows (shown or worked on today) are never touched. */
const KEEP_ONE: Kind[] = ['review', 'repertoire', 'check'];
export function fitBudget(items: PlanItem[], pace: Record<Kind, number>, ms: number, fixed: (i: PlanItem) => boolean = () => false): PlanItem[] {
  let over = items.reduce((n, i) => n + i.target * pace[i.kind], 0) - ms;
  const out = [...items];
  for (let k = out.length - 1; k >= 0 && over > 0; k--) {
    const i = out[k];
    if (fixed(i)) continue;
    const target = Math.max(k === 0 || KEEP_ONE.includes(i.kind) ? 1 : 0, i.target - Math.ceil(over / pace[i.kind]));
    over -= (i.target - target) * pace[i.kind];
    out[k] = { ...i, target };
  }
  return out.filter((i) => i.target > 0);
}
