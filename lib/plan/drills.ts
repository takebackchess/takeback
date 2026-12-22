// The plan's newer drills: one rotating "thinking skill" a day, and the endgame syllabus when positions are due.
import { loadCards, stateOf, type Cards } from '@/lib/endgames/progress';
import { SYLLABUS } from '@/lib/endgames/syllabus';
import { loadClock } from '@/lib/puzzles/clockDrill';
import { loadDeep } from '@/lib/puzzles/deep';
import { loadDefence } from '@/lib/puzzles/defence';
import { loadPositional } from '@/lib/puzzles/positional';
import { loadThreat } from '@/lib/puzzles/threat';
import { dayNumber } from './day';

export const THINKING = ['threat', 'positional', 'defence', 'deep'] as const;
/** With the clock drill, which has no turn in the rotation: it comes up when time trouble is a target, or its results ask for it. */
export const DRILLS = [...THINKING, 'clock'] as const;
export type Thinking = (typeof DRILLS)[number];


/** A day key's ISO weekday (1 Monday … 7 Sunday), from the key alone so every device agrees. Day 0 (1 January 1970)
 *  was a Thursday. */
export const isoWeekday = (day: string) => ((dayNumber(day) + 3) % 7) + 1;

/** T18, V18: the strong level's deep days, as ISO weekdays. With training days picked (lib/settings.ts trainingDays):
 *  the first of the week, and with four or more a second, the middle one of the rest (Mon Tue Thu Sat: Monday and
 *  Thursday). None picked: Wednesday and Saturday, as before. */
export function deepDays(training: readonly number[] = []): number[] {
  const days = [...new Set(training)].filter((d) => Number.isInteger(d) && d >= 1 && d <= 7).sort((a, b) => a - b);
  if (!days.length) return [3, 6];
  return days.length >= 4 ? [days[0], days[days.length >> 1]] : [days[0]];
}
export const isDeepDay = (day: string, training?: readonly number[]) => deepDays(training).includes(isoWeekday(day));

/** Today's drill first, then the rest in rotation order. `day` is a local YYYY-MM-DD (dayKey), so the pick turns at
 *  local midnight and is the same on every reload of the day. Strong: the deep exercise leads on its days (`training`:
 *  the picked training days, deepDays) and comes last on the others (only when nothing else has positions), so it is
 *  the main item once or twice a week. */
export function thinkingOrder(day: string, strong = false, training?: readonly number[]): Thinking[] {
  if (strong) {
    const rest = THINKING.filter((k) => k !== 'deep');
    const n = dayNumber(day) % rest.length;
    const rotated = [...rest.slice(n), ...rest.slice(0, n)];
    return isDeepDay(day, training) ? ['deep', ...rotated] : [...rotated, 'deep'];
  }
  const n = dayNumber(day) % THINKING.length;
  return [...THINKING.slice(n), ...THINKING.slice(0, n)];
}

/** The day's order with the drills you need first (lib/skillRecord.ts leadDrills); a strong player's deep day stays deep. */
export const withLeads = (order: Thinking[], leads: Thinking[], deep: boolean): Thinking[] =>
  [...new Set<Thinking>([...(deep ? ['deep' as const] : []), ...leads, ...order])];

/** U11, V18: thinking drills a day adds beside its own with a longer budget, one per 45 minutes: a second from 45, a third
 *  at 90. */
export const extraDrills = (minutes: number) => Math.min(2, Math.floor(minutes / 45));

/** The first drill in `order` that has something to do; checked one by one, so usually only one loader runs. */
export async function pickThinking(order: Thinking[], available: (k: Thinking) => Promise<boolean>): Promise<Thinking | undefined> {
  for (const k of order) if (await available(k)) return k;
  return undefined;
}

// The drills' own loaders read stored analysis only, no engine search.
export const LOAD: Record<Thinking, (now: number) => Promise<{ list: { id: string }[] }>> = { threat: loadThreat, positional: loadPositional, defence: loadDefence, deep: loadDeep, clock: loadClock };

/** The positions a drill can give today: those left plus those done today (done positions leave its list). Above zero
 *  it is available, so a drill done today stays the day's item once its list is empty; and its row never asks for more
 *  than this (V18: a longer budget's target could otherwise never be finished). */
export const thinkingCount = (now: number, doneToday: (k: Thinking) => number) => async (k: Thinking) =>
  doneToday(k) + (await LOAD[k](now)).list.length;

/** Syllabus positions due now (the syllabus page's own `due` state), and those reviewed since `midnight`. */
export function endgameCounts(cards: Cards, now: number, midnight: number): { due: number; today: number; dueOrToday: number } {
  const due = (id: string) => stateOf(cards[id], now) === 'due';
  const today = (id: string) => (cards[id]?.last_review ?? -Infinity) >= midnight;
  return {
    due: SYLLABUS.filter((p) => due(p.id)).length,
    today: SYLLABUS.filter((p) => today(p.id)).length,
    dueOrToday: SYLLABUS.filter((p) => due(p.id) || today(p.id)).length,
  };
}

export const loadEndgameCounts = async (now: number) => endgameCounts(await loadCards(), now, new Date(now).setHours(0, 0, 0, 0));
