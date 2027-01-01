// T19: a weekly target instead of a daily streak as the main measure, so a rest day costs nothing.
import { db } from '@/lib/db';
import { loadCards } from '@/lib/endgames/progress';
import { loadResults } from '@/lib/puzzles/playout';
import { dayKey } from './day';
import { DEFAULT_MS } from './estimate';
import { CLOCK } from './clock';

export { addWorkTime, TRAINING } from './clock';

/** A day counts as a session with the plan done, or with this much work. */
export const SESSION_MS = 15 * 60_000;
// Rows that keep no duration count this long each. shortcut: a guess per kind; the work clock below is the better measure.
const MEMORY_MS = 180_000, ENDGAME_MS = 180_000, PLAYOUT_MS = 300_000, BLINDFOLD_MS = 300_000;
// One attempt left open in a tab counts this much at most.
const MAX_ATTEMPT_MS = 30 * 60_000;
const DONE = 'plan:done:';
/** Monday 00:00 (local) of the week holding `now`. */
export function weekStart(now: number): number {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)).getTime();
}

/** Sessions this week: days (dayKey) with the plan done, or with at least SESSION_MS of work. A day's work is the
 *  larger of what its rows add up to and its clocked time (`clocked`: ms per day key), never both: they overlap. */
export const weekSessions = (work: { at: number; ms: number }[], doneDays: Iterable<string>, clocked: Record<string, number> = {}): number =>
  sessionsOf(dayWork(work, clocked), doneDays);

/** A day's work in ms, by day key: the larger of its rows' sum and its clocked time. */
function dayWork(work: { at: number; ms: number }[], clocked: Record<string, number>): Record<string, number> {
  const ms: Record<string, number> = {};
  // a row with no usable duration (an older or hand-edited one) adds nothing, rather than making the day's sum NaN
  for (const w of work) ms[dayKey(w.at)] = (ms[dayKey(w.at)] ?? 0) + (Number.isFinite(w.ms) ? Math.max(0, w.ms) : 0);
  for (const [day, c] of Object.entries(clocked)) ms[day] = Math.max(ms[day] ?? 0, c);
  return ms;
}

function sessionsOf(ms: Record<string, number>, doneDays: Iterable<string>): number {
  const days = new Set(doneDays);
  for (const [day, v] of Object.entries(ms)) if (v >= SESSION_MS) days.add(day);
  return days.size;
}

/** Marks a day's plan done (a settings row per day, so sync, which merges rows by key, carries it). */
export const markDone = (now: number) => db.settings.put({ key: DONE + dayKey(now), value: true }).catch(() => {});

const atOf = (v: unknown) => (v as { at?: unknown } | null)?.at;

export const loadWeek = async (now: number): Promise<number> => (await loadWeekDays(now)).sessions;

/** This week, Monday to Sunday: each day's work as the session count measures it (ms) and whether the day counts as a
 *  session; and the sessions so far. */
/** The week as the plan page shows it: worked ms per day, today and the training days as ISO weekdays. */
export type WeekPlan = { ms: number[]; today: number; training: number[] };

/** Today is left out of the training days, and nothing was done on it so far. */
export const isRest = ({ ms, today, training }: WeekPlan): boolean => !training.includes(today) && !(ms[today - 1] >= 60_000);

export async function loadWeekDays(now: number) {
  const from = weekStart(now);
  const since = (prefix: string) => db.settings.where('key').startsWith(prefix).toArray()
    .then((rows) => rows.flatMap((r) => { const at = atOf(r.value); return typeof at === 'number' && at >= from ? [at] : []; }));
  const [attempts, runs, memory, blind, ends, outs, done, clock, selfs, preps] = await Promise.all([
    db.puzzleAttempts.where('at').aboveOrEqual(from).toArray(), db.puzzleRuns.where('at').aboveOrEqual(from).toArray(),
    db.memoryRuns.where('at').aboveOrEqual(from).toArray(), db.blindfoldRuns.where('at').aboveOrEqual(from).toArray(),
    loadCards(), loadResults(),
    db.settings.where('key').between(DONE + dayKey(from), `${DONE}9`).primaryKeys(), // every day key from Monday on
    db.settings.where('key').between(CLOCK + dayKey(from), `${CLOCK}9`).toArray(),
    since('selfreview:'), // lib/review/self.ts: a game reviewed yourself (`at`: saved last)
    since('prep:'), // lib/prep.ts: a prep sheet built (`at`: made)
  ]);
  // endgame and play-out cards keep only their last review: older reviews this week are not seen
  const reviewed = (cards: Record<string, { last_review?: number }>, ms: number) =>
    Object.values(cards).flatMap((c) => (c.last_review !== undefined && c.last_review >= from ? [{ at: c.last_review, ms }] : []));
  const clocked: Record<string, number> = {};
  for (const r of clock) {
    const day = r.key.slice(CLOCK.length, CLOCK.length + 10);
    if (typeof r.value === 'number' && Number.isFinite(r.value)) clocked[day] = (clocked[day] ?? 0) + r.value;
  }
  // rows without a time of their own: a guess, only for a day the clock knows nothing of (all their pages are clocked)
  const guessed = [
    ...memory.map((r) => ({ at: r.at, ms: MEMORY_MS })),
    ...blind.map((r) => ({ at: r.at, ms: BLINDFOLD_MS })),
    ...reviewed(ends, ENDGAME_MS), ...reviewed(outs, PLAYOUT_MS),
    ...selfs.map((at) => ({ at, ms: DEFAULT_MS.selfreview })), ...preps.map((at) => ({ at, ms: DEFAULT_MS.prep })),
  ];
  const ms = dayWork([
    ...attempts.map((a) => ({ at: a.at, ms: Math.min(MAX_ATTEMPT_MS, a.timeMs) })),
    ...runs.map((r) => ({ at: r.at, ms: r.durationMs })),
    ...guessed.filter((g) => !clocked[dayKey(g.at)]),
  ], clocked);
  const doneDays = new Set((done as string[]).map((k) => k.slice(DONE.length)));
  const mon = new Date(from);
  const days = Array.from({ length: 7 }, (_, i) => dayKey(new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i).getTime()));
  return { sessions: sessionsOf(ms, doneDays), days: days.map((day) => ({ day, ms: ms[day] ?? 0, session: doneDays.has(day) || (ms[day] ?? 0) >= SESSION_MS })) };
}
