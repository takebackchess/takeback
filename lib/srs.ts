import { heldBack } from '@/lib/review/self';
import { createEmptyCard, fsrs, Rating, State, type Card, type Grade } from 'ts-fsrs';
import { db } from '@/lib/db';
import { countTraining } from '@/lib/count';
import { newPaused } from '@/lib/plan/tournament';
import { askServerTime, serverNow } from '@/lib/serverTime';
import type { AttemptRow, CardRow, MistakeRow, StoredCard } from '@/lib/types';
import { saveResult } from '@/lib/saving';
import Dexie from 'dexie';

// whole days, no same-day steps: a position answered today, right or wrong, is done for today (415)
const daily = fsrs({ enable_short_term: false });
const toStored = (c: Card): StoredCard => ({ ...c, due: c.due.getTime(), last_review: c.last_review?.getTime() });
// A last review (or a new card's making) more than a day ahead was dated by a wrong clock (108): it is not believed, nor
// is the due date counted from it. Read that way only, never rewritten. It must lie ahead of the server's clock too:
// ahead of this device's alone, today's clock is the one that is wrong, and the review was real (241).
const datedAt = (c: StoredCard | undefined) => c?.last_review ?? (c?.reps === 0 ? c.due : 0);
const wrongClock = (c: StoredCard | undefined, now: number) => {
  const server = serverNow(now);
  return server !== undefined && datedAt(c) > Math.max(now, server) + 864e5;
};
/** Before reading what is due: a card dated ahead of this device's clock needs the server's to judge it. */
export const checkClock = async (cards: (StoredCard | undefined)[], now: number) => { if (cards.some((c) => datedAt(c) > now + 864e5)) await askServerTime(); };
/** A review's time: never before the last one, which another device's clock may have put ahead (the scheduler refuses it). */
const when = (c: StoredCard | undefined, now: number) => new Date(wrongClock(c, now) ? now : Math.max(now, c?.last_review ?? 0));
const fromStored = (c: StoredCard, now: number): Card =>
  ({ ...c, due: new Date(c.due), last_review: c.last_review === undefined ? undefined : new Date(wrongClock(c, now) ? now : c.last_review) });
/** `c` after an answer: due from the start of a day, the next one at the earliest. A miss is kept as being learned again. */
const graded = (c: StoredCard, grade: Grade, now: number): StoredCard => {
  const next = toStored(daily.next(fromStored(c, now), when(c, now), grade).card);
  // by the calendar, not by 24-hour days: on the day clocks go back, a miss just after midnight came due that same day
  const day = new Date(when(c, now));
  const due = new Date(day.getFullYear(), day.getMonth(), day.getDate() + (grade === Rating.Again ? 1 : Math.max(1, next.scheduled_days))).getTime();
  return { ...next, due, ...(grade === Rating.Again && { state: State.Relearning }) };
};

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
/** When a card is asked: from the start of the day it falls due (144), and never on the day it was answered, whatever
 *  wait of minutes an older version stored (415). Read that way, not written, so a card's own time stays. */
export const askedFrom = (c: StoredCard, now: number): number => {
  if (wrongClock(c, now)) return now;
  if (!c.reps) return c.due;
  return Math.max(new Date(c.due).setHours(0, 0, 0, 0), new Date(c.last_review ?? 0).setHours(24, 0, 0, 0));
};

/** Due now: from the start of its day, or because a clock that was wrong dated it. */
export const isDue = (c: StoredCard, now: number) => askedFrom(c, now) <= now;

/** Due review cards plus at most NEW_PER_DAY new cards a (local) day, oldest first. */
export async function dueCards(now = Date.now()): Promise<{ card: CardRow; mistake: MistakeRow }[]> {
  await syncCards(now); // every reader (puzzles, plan, home) sees cards for mistakes analysed since the last visit
  const [due, held, later] = await Promise.all([db.cards.where('due').belowOrEqual(now).filter((c) => isDue(c.fsrs, now)).toArray(), heldBack(), // sorted by due
    db.cards.where('due').above(now).toArray()]);
  await checkClock(later.map((c) => c.fsrs), now);
  const all = [...due, ...later.filter((c) => isDue(c.fsrs, now)).map((c) => ({ ...c, due: now }))];
  const found = await db.mistakes.bulkGet(all.map((c) => c.mistakeId));
  // games waiting for your own review give no cards yet (before they take a new-card slot)
  const keep = all.map((_, i) => !found[i] || !held.has(found[i]!.gameId));
  const cards = all.filter((_, i) => keep[i]), mistakes = found.filter((_, i) => keep[i]);
  const midnight = new Date(now).setHours(0, 0, 0, 0), tomorrow = new Date(now).setHours(24, 0, 0, 0);
  // none in the last two days before a tournament and on its days: reviews only (lib/plan/tournament.ts)
  let room = (await newPaused(now)) ? 0 : NEW_PER_DAY - (await db.cards.filter((c) => (c.introducedAt ?? -Infinity) >= midnight && c.introducedAt! < tomorrow).count());
  // ruling 9: orphans skipped (before they take a new-card slot)
  // time-scramble mistakes are noise, also for cards made before they were excluded
  return cards.flatMap((card, i) => (!mistakes[i] || mistakes[i]!.tags.includes('time_trouble') || (card.fsrs.reps === 0 && room-- <= 0) ? [] : [{ card, mistake: mistakes[i]! }]));
}

/** `'hard'`: a line card whose first move was found but a later one slipped. */
export async function reviewCard(id: string, solved: boolean | 'hard', now = Date.now()): Promise<CardRow> {
  return db.transaction('rw', db.cards, db.mistakes, async () => {
    const row = await db.cards.get(id);
    if (!row) throw new Error(`no card ${id}`);
    const next = graded(row.fsrs, solved === 'hard' ? Rating.Hard : solved ? Rating.Good : Rating.Again, now);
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
  graded(c ?? toStored(createEmptyCard(new Date(now))), solved ? Rating.Good : Rating.Again, now);

/** A position, whatever the move counters say. */
export const positionOf = (fen: string) => fen.split(' ', 4).join(' ');
const samePosition = (a: string, b: string) => positionOf(a) === positionOf(b);

/** The position `id` was answered today while it was on the board here, `timeMs` before `now`: in another tab, or on a
 *  synced device. One question, so the first answer is the one that counts (183). */
export async function answeredMeanwhile(id: string, timeMs: number, now = Date.now()): Promise<boolean> {
  const at = (await db.cards.get(id))?.fsrs.last_review ?? -Infinity;
  return at <= now && at > now - timeMs && at >= new Date(now).setHours(0, 0, 0, 0);
}

// drills that ask for the best move in a position of yours: their answer is its mistake card's too
const ANSWERS_CARD = new Set<AttemptRow['mode']>(['critical', 'clock', 'deep', 'defence', 'positional']);

/** Inside a larger save, that one says whether it was stored. */
export const recordAttempt = (a: Omit<AttemptRow, 'id'>): Promise<void> => (Dexie.currentTransaction ? addAttempt(a) : saveResult(addAttempt(a)));
async function addAttempt(a: Omit<AttemptRow, 'id'>): Promise<void> {
  if (!ANSWERS_CARD.has(a.mode)) { await db.puzzleAttempts.add(a); void countTraining(); return; }
  await db.transaction('rw', db.puzzleAttempts, db.cards, db.mistakes, async () => {
    if (await answeredMeanwhile(a.puzzleId, a.timeMs, a.at)) return;
    await db.puzzleAttempts.add(a);
    if (await db.cards.get(a.puzzleId)) await reviewCard(a.puzzleId, a.solved, a.at);
  });
  void countTraining();
}

export async function attemptedIds(): Promise<Set<string>> {
  return new Set((await db.puzzleAttempts.orderBy('puzzleId').keys()) as string[]);
}
