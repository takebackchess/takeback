import type { Tag } from '@/lib/analysis/tags';
import { db } from '@/lib/db';
import { heldBack } from '@/lib/review/self';
import { dueCards, positionOf } from '@/lib/srs';
import type { MistakeRow } from '@/lib/types';

export const OWN_FIRST = 3; // your own positions of a pattern in a day, then its puzzles

/** The next of your own positions of a pattern: those reviewed least first (`reps`: each card's reviews so far), then
 *  the costliest, one per position, never a time-scramble slip; none once OWN_FIRST of them are in `seen`. */
export function pickOwnFirst(tag: Tag, mistakes: MistakeRow[], reps: ReadonlyMap<string, number>, seen: ReadonlySet<string>): MistakeRow | undefined {
  const mine = mistakes.filter((m) => m.tags.includes(tag));
  const done = mine.filter((m) => seen.has(m.id)), at = new Set(done.map((m) => positionOf(m.fen)));
  if (done.length >= OWN_FIRST) return undefined;
  return mine.filter((m) => m.bestUci && reps.has(m.id) && !m.tags.includes('time_trouble') && !at.has(positionOf(m.fen)))
    .sort((a, b) => reps.get(a.id)! - reps.get(b.id)! || b.winDrop - a.winDrop)[0];
}

/** Read from the device: what was answered today counts with `seen`, and a card never reviewed comes only while the due
 *  list has room for new ones (the daily limit, the days before a tournament: lib/srs.ts dueCards). Games waiting for
 *  your own review give none yet, as they give no cards. */
export async function ownFirst(tag: Tag, seen: ReadonlySet<string>, now = Date.now()): Promise<MistakeRow | undefined> {
  const fresh = (await dueCards(now)).some((d) => d.card.fsrs.reps === 0); // it also gives every mistake its card, so its result can be saved
  const [mistakes, cards, held, today] = await Promise.all([db.mistakes.toArray(), db.cards.toArray(), heldBack(),
    db.puzzleAttempts.where('at').aboveOrEqual(new Date(now).setHours(0, 0, 0, 0)).toArray()]);
  const reps = new Map(cards.filter((c) => fresh || c.fsrs.reps > 0).map((c) => [c.id, c.fsrs.reps]));
  return pickOwnFirst(tag, mistakes.filter((m) => !held.has(m.gameId)), reps, new Set([...seen, ...today.map((a) => a.puzzleId)]));
}
