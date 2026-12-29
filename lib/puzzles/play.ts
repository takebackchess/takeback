import { heldBack } from '@/lib/review/self';
import { newPaused } from '@/lib/plan/tournament';
import { db } from '@/lib/db';
import { answeredMeanwhile, askedFrom, isDue, recordAttempt, reviewCard } from '@/lib/srs';
import { saveResult } from '@/lib/saving';
import type { AttemptRow, CardRow } from '@/lib/types';
import type { Puzzle } from './data';
import { keepMiss } from './missed';
import { eloUpdate, getRating, saveRating } from './rating';

type Result = { solved: boolean; timeMs: number; partial?: boolean; calc?: boolean; depth?: number; of?: number } & Pick<AttemptRow, 'cands' | 'bestListed' | 'missedKinds' | 'sure'>;
// calculation mode, said sure first, how far into the line you got (S6), and the candidates listed first
const extraOf = (r: Result) => ({ ...(r.calc && { calc: true as const }), ...(r.sure && { sure: true as const }), ...(r.of !== undefined && { depth: r.depth ?? 0, of: r.of }),
  ...(r.cands && { cands: r.cands, ...(r.bestListed !== undefined && { bestListed: r.bestListed, missedKinds: r.missedKinds ?? [] }) }) });

// ruling 5: database modes rate the first try, which is the whole result since a wrong move ends the puzzle
export const settlePuzzle = (p: Puzzle, mode: 'targeted' | 'rated' | 'theme', r: Result, now = Date.now()) =>
  saveResult(db.transaction('rw', db.settings, db.puzzleAttempts, async () => {
    const { rating: before, n } = await getRating();
    const after = eloUpdate(before, p.rating, r.solved, n);
    await saveRating({ rating: after, n: n + 1 });
    await recordAttempt({ puzzleId: p.id, mode, solved: r.solved, timeMs: r.timeMs, ratingBefore: before, ratingAfter: after, at: now, puzzleRating: p.rating, themes: p.themes, ...extraOf(r) });
    if (!r.solved) await keepMiss(p, now);
    return { before, after };
  }));

// ruling 9: your-mistakes cards never touch the puzzle rating; a slip after the first move of the line is Hard, not Again.
// S3: the board reports the first try the moment it goes wrong, before any "One move back" or retry, so a takeback can
// never turn a miss into a pass: a first move missed stays Again, a later slip stays Hard, and only a clean solve is Good.
export const settleMistake = (id: string, r: Result, now = Date.now()) =>
  saveResult(db.transaction('rw', db.cards, db.mistakes, db.puzzleAttempts, async () => {
    if (await answeredMeanwhile(id, r.timeMs, now)) return; // the same card in another tab: its first answer counts
    await reviewCard(id, r.solved || (r.partial ? 'hard' : false), now);
    await recordAttempt({ puzzleId: id, mode: 'mistakes', solved: r.solved, timeMs: r.timeMs, at: now, ...extraOf(r) });
  }));

/** A lesson's position of your own (components/learn/Lesson.tsx). A card already reviewed today and not due again is
 *  practice and saves nothing: "Start again", or a lesson after Due today, would rate the same card twice in a day. */
export const settleLessonMistake = async (id: string, r: Result, now = Date.now()) => {
  const c = await db.cards.get(id);
  if (c && !isDue(c.fsrs, now) && (c.fsrs.last_review ?? -Infinity) >= new Date(now).setHours(0, 0, 0, 0)) return;
  await settleMistake(id, r, now);
};

// critical moments are practice, not rated: solved, the position is done; missed, it comes back (lib/puzzles/again.ts)
export const settleCritical = (id: string, r: Result, now = Date.now()) =>
  recordAttempt({ puzzleId: id, mode: 'critical', solved: r.solved, timeMs: r.timeMs, at: now, ...extraOf(r) });

/** Earliest time a card with a live mistake comes due after `now`; the next local midnight if new cards wait behind the daily cap. */
export async function nextReview(now = Date.now()): Promise<number | undefined> {
  const held = await heldBack();
  // orphans, and cards of games waiting for your own review, never come due
  const live = async (c: CardRow) => { const m = await db.mistakes.get(c.mistakeId); return !!m && !held.has(m.gameId); };
  let at: number | undefined;
  for (const c of await db.cards.where('due').above(now).toArray()) { // by due date; each is asked from askedFrom, at most a day before
    if (at !== undefined && c.due - 25 * 3_600_000 >= at) break;
    if (await live(c)) at = Math.min(at ?? Infinity, askedFrom(c.fsrs, now));
  }
  // past their date and still not asked: a card answered today with a wait of minutes (415), or a new one behind the
  // daily cap, which a tournament holds back past midnight too
  const paused = await newPaused(now);
  for (const c of await db.cards.where('due').belowOrEqual(now).filter((c) => (c.fsrs.reps ? !isDue(c.fsrs, now) : !paused)).toArray())
    if (await live(c)) return Math.min(at ?? Infinity, new Date(now).setHours(24, 0, 0, 0));
  return at;
}

/** Candidates first: the engine's verdict on the list, added to the newest attempt at this puzzle once it's ready. */
export async function addJudging(puzzleId: string, j: { bestListed: boolean; missedKinds: string[] }): Promise<void> {
  const last = (await db.puzzleAttempts.where('puzzleId').equals(puzzleId).sortBy('at')).findLast((a) => a.cands !== undefined);
  if (last?.id !== undefined) await db.puzzleAttempts.update(last.id, { bestListed: j.bestListed, missedKinds: j.missedKinds });
}
