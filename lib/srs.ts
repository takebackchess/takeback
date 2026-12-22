import { heldBack } from '@/lib/review/self';
import { createEmptyCard, fsrs, Rating, type Card } from 'ts-fsrs';
import { db } from '@/lib/db';
import { countTraining } from '@/lib/count';
import { newPaused } from '@/lib/plan/tournament';
import type { AttemptRow, CardRow, MistakeRow, StoredCard } from '@/lib/types';

const f = fsrs();
const daily = fsrs({ enable_short_term: false }); // whole days, no same-day steps
const toStored = (c: Card): StoredCard => ({ ...c, due: c.due.getTime(), last_review: c.last_review?.getTime() });
/** A review's time: never before the last one, which another device's clock may have put ahead (the scheduler refuses it). */
const when = (c: StoredCard | undefined, now: number) => new Date(Math.max(now, c?.last_review ?? 0));
const fromStored = (c: StoredCard): Card => ({ ...c, due: new Date(c.due), last_review: c.last_review === undefined ? undefined : new Date(c.last_review) });

export async function syncCards(now = Date.now()): Promise<number> {
  return db.transaction('rw', db.mistakes, db.cards, async () => {
    const have = new Set(await db.cards.toCollection().primaryKeys());
    const rows: CardRow[] = (await db.mistakes.toArray())
      .filter((m) => m.bestUci && !m.tags.includes('time_trouble') && !have.has(m.id)) // a time-scramble slip is not a knowledge gap
      .map((m) => { const fsrs = toStored(createEmptyCard(new Date(now))); return { id: m.id, mistakeId: m.id, due: fsrs.due, fsrs }; });
    await db.cards.bulkAdd(rows);
    return rows.length;
  });
}

export const NEW_PER_DAY = 10;

/** Due review cards plus at most NEW_PER_DAY new cards a (local) day, oldest first. */
export async function dueCards(now = Date.now()): Promise<{ card: CardRow; mistake: MistakeRow }[]> {
  await syncCards(now); // every reader (puzzles, plan, home) sees cards for mistakes analysed since the last visit
  const [all, held] = await Promise.all([db.cards.where('due').belowOrEqual(now).toArray(), heldBack()]); // sorted by due
  const found = await db.mistakes.bulkGet(all.map((c) => c.mistakeId));
  // games waiting for your own review give no cards yet (before they take a new-card slot)
  const keep = all.map((_, i) => !found[i] || !held.has(found[i]!.gameId));
  const cards = all.filter((_, i) => keep[i]), mistakes = found.filter((_, i) => keep[i]);
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  // none in the last two days before a tournament and on its days: reviews only (lib/plan/tournament.ts)
  let room = (await newPaused(now)) ? 0 : NEW_PER_DAY - (await db.cards.filter((c) => (c.introducedAt ?? -Infinity) >= midnight).count());
  // ruling 9: orphans skipped (before they take a new-card slot)
  // time-scramble mistakes are noise, also for cards made before they were excluded
  return cards.flatMap((card, i) => (!mistakes[i] || mistakes[i]!.tags.includes('time_trouble') || (card.fsrs.reps === 0 && room-- <= 0) ? [] : [{ card, mistake: mistakes[i]! }]));
}

/** `'hard'`: a line card whose first move was found but a later one slipped. */
export async function reviewCard(id: string, solved: boolean | 'hard', now = Date.now()): Promise<CardRow> {
  return db.transaction('rw', db.cards, db.mistakes, async () => {
    const row = await db.cards.get(id);
    if (!row) throw new Error(`no card ${id}`);
    const next = toStored(f.next(fromStored(row.fsrs), when(row.fsrs, now), solved === 'hard' ? Rating.Hard : solved ? Rating.Good : Rating.Again).card);
    const out: CardRow = { ...row, due: next.due, fsrs: next, ...(row.fsrs.reps === 0 && { introducedAt: now }) };
    await db.cards.put(out);
    // the same position from another game is the same question: its card moves along
    const fen = (await db.mistakes.get(row.mistakeId))?.fen;
    const twins = fen === undefined ? [] : await db.mistakes.filter((m) => m.id !== row.mistakeId && samePosition(m.fen, fen)).primaryKeys();
    for (const t of await db.cards.bulkGet(twins)) if (t) await db.cards.put({ ...t, due: next.due, fsrs: next });
    return out;
  });
}

/** One FSRS review of a card kept outside db.cards (a new card when `c` is undefined). */
export const reviewStored = (c: StoredCard | undefined, solved: boolean, now = Date.now()): StoredCard =>
  toStored(f.next(c ? fromStored(c) : createEmptyCard(new Date(now)), when(c, now), solved ? Rating.Good : Rating.Again).card);

/** The same thing on whole days, for a miss with no card: due from the start of a day, the next one at the earliest. */
export const reviewDaily = (c: StoredCard | undefined, solved: boolean, now = Date.now()): StoredCard => {
  const next = toStored(daily.next(c ? fromStored(c) : createEmptyCard(new Date(now)), when(c, now), solved ? Rating.Good : Rating.Again).card);
  // by the calendar, not by 24-hour days: on the day clocks go back, a miss just after midnight came due that same day
  const day = new Date(when(c, now));
  return { ...next, due: new Date(day.getFullYear(), day.getMonth(), day.getDate() + Math.max(1, next.scheduled_days)).getTime() };
};

/** A position, whatever the move counters say. */
export const positionOf = (fen: string) => fen.split(' ', 4).join(' ');
const samePosition = (a: string, b: string) => positionOf(a) === positionOf(b);

// drills that ask for the best move in a position of yours: their answer is its mistake card's too
const ANSWERS_CARD = new Set<AttemptRow['mode']>(['critical', 'clock', 'deep', 'defence', 'positional']);

export async function recordAttempt(a: Omit<AttemptRow, 'id'>): Promise<void> {
  if (!ANSWERS_CARD.has(a.mode)) { await db.puzzleAttempts.add(a); void countTraining(); return; }
  await db.transaction('rw', db.puzzleAttempts, db.cards, db.mistakes, async () => {
    await db.puzzleAttempts.add(a);
    if (await db.cards.get(a.puzzleId)) await reviewCard(a.puzzleId, a.solved, a.at);
  });
  void countTraining();
}

export async function attemptedIds(): Promise<Set<string>> {
  return new Set((await db.puzzleAttempts.orderBy('puzzleId').keys()) as string[]);
}
