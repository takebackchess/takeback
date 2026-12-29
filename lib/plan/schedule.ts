// What the review schedule does, read off the schedule itself (lib/srs.ts, FSRS): the picture on /due is drawn from
// this, and an answered item says when it is back. Nothing here is written down by hand, so it can't go out of date.
import { fsrs } from 'ts-fsrs';
import { db } from '@/lib/db';
import { askedFrom, reviewStored } from '@/lib/srs';
import type { StoredCard } from '@/lib/types';
import type { DueItem } from './due';

const DAY = 864e5;
/** One wait between two visits. `days`: how long; `recall`: the chance of still knowing it, sampled evenly from the
 *  answer (1) to the next visit. */
export type Gap = { days: number; recall: number[] };

/** A new mistake card answered with `answers`, each on the day it is due: the wait after each answer. */
export function gaps(answers: boolean[], samples = 12): Gap[] {
  const f = fsrs();
  let card: StoredCard | undefined, now = new Date(1970, 0, 1).getTime(); // a midnight, as every date the schedule sets
  return answers.map((solved) => {
    card = reviewStored(card, solved, now);
    const days = Math.round((card.due - now) / DAY), { stability } = card;
    now = card.due;
    return { days, recall: Array.from({ length: samples + 1 }, (_, i) => f.forgetting_curve((days * i) / samples, stability)) };
  });
}

/** When an item just answered is asked again, from the card its answer wrote; undefined where it has none (a critical
 *  moment, a hand-off). Call it once the answer is saved. */
export async function nextVisit(item: DueItem, now = Date.now()): Promise<number | undefined> {
  if (item.kind === 'cards') { const c = await db.cards.get(item.id); return c && askedFrom(c.fsrs, now); }
  const key = item.kind === 'lines' ? `repertoire:${item.id}` : item.kind === 'missed' ? `missed:${item.id}` : undefined;
  const c = key && ((await db.settings.get(key))?.value as StoredCard | undefined);
  return c && typeof c.due === 'number' ? askedFrom(c, now) : undefined;
}

const UNITS = [['month', 30.4], ['week', 7], ['day', 1]] as const;
/** A wait in the unit people say it in: 1 day, 11 days, 7 weeks, 5 months. */
export function inUnit(days: number): [number, 'month' | 'week' | 'day'] {
  const [unit, size] = UNITS[days >= 90 ? 0 : days >= 21 ? 1 : 2];
  return [Math.round(days / size), unit];
}
