import { db } from '@/lib/db';
import { dayKey, daysBetween } from '@/lib/plan/day';
import { SESSION_SIZE } from '@/lib/session';

// How many people the app helps, as daily totals and nothing else (app/api/count): no id, no cookie, nothing kept in the
// browser for it. Each step is read off the training already stored here, so it is sent once.
// visit: the app was opened; import: the first games; session: the first SESSION_SIZE puzzles; back: the first training
// on a later day of the first week; week2: the first in the second week.
export const COUNTS = ['visit', 'import', 'session', 'back', 'week2'] as const;
export type Count = (typeof COUNTS)[number];

/** Adds one to today's total. Lost when offline; automated browsers, tests and development aren't counted. */
export function count(what: Count) {
  if (process.env.NODE_ENV !== 'production' || navigator.webdriver) return;
  void fetch('/api/count', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(what), keepalive: true, credentials: 'omit' }).catch(() => {});
}

/** The steps reached by the answer just stored: the `n`th here, at `now`, after the one at `before`, the first at `first`. */
export function reached(n: number, first: number, before: number, now: number): Count[] {
  const day = (at: number) => daysBetween(dayKey(first), dayKey(at));
  const out: Count[] = n === SESSION_SIZE ? ['session'] : [];
  if (n > 1 && day(now) >= 1 && day(now) < 7 && day(before) < 1) out.push('back');
  if (n > 1 && day(now) >= 7 && day(now) < 14 && day(before) < 7) out.push('week2');
  return out;
}

/** Counts what the answer just stored has reached. Never fails: an answer must not be lost over it. */
export async function countTraining() {
  try {
    const byTime = () => db.puzzleAttempts.orderBy('at');
    const [n, first, last] = await Promise.all([db.puzzleAttempts.count(), byTime().first(), byTime().reverse().limit(2).toArray()]);
    if (first && last.length === 2) reached(n, first.at, last[1].at, last[0].at).forEach(count);
  } catch { /* not counted */ }
}
