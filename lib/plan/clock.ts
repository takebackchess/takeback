// U10: training-page time, kept apart from week.ts so the layout's WorkClock does not pull the week's loaders
// (and ts-fsrs through lib/endgames/progress) into every page.
import { db } from '@/lib/db';
import { dayKey } from './day';

/** One settings row per day and device (`plan:time:<day>:<device>`), so sync, which merges rows by key, adds
 *  devices up instead of keeping one. Rows only see the seconds to each answer. */
export const CLOCK = 'plan:time:';
/** The pages whose time counts, after an optional locale prefix; /games alone is the list, /games/<id> a game's review.
 *  /plan/run is not here: its own clock (components/plan/RunClock.tsx) adds the very minutes it shows. */
export const TRAINING = /^\/(?:[a-z]{2}\/)?(?:puzzles|due|prep|memory|blindfold|masters|play|homework|games\/[^/]+)(?:\/|$)/;

/** A tab counts as used for this long after the last key, pointer or scroll. */
export const IDLE_MS = 5 * 60_000;
export const USED = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const;

const DEVICE_KEY = 'blindspot:device';
export function deviceId(): string {
  const made = Math.random().toString(36).slice(2, 10);
  try {
    const had = localStorage.getItem(DEVICE_KEY);
    if (had) return had;
    localStorage.setItem(DEVICE_KEY, made);
  } catch { /* storage blocked: this tab counts as a device of its own */ }
  return made;
}

/** Adds `ms` of training-page time to today's row for this device (components/plan/WorkClock.tsx). */
export const addWorkTime = (ms: number, now: number, device: string) => db.transaction('rw', db.settings, async () => {
  const key = `${CLOCK}${dayKey(now)}:${device}`;
  const had = (await db.settings.get(key))?.value;
  await db.settings.put({ key, value: (typeof had === 'number' && Number.isFinite(had) ? had : 0) + ms });
});
