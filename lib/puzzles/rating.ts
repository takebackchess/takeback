import { db } from '@/lib/db';
import { getLevel, type Level } from '@/lib/settings';

export type PuzzleRating = { rating: number; n: number };

/** W27: a rating stays provisional for its first rated attempts, while it moves fast (eloUpdate) from a seed that is
 *  only a guess (the level's, or the game rating at import). */
export const PROVISIONAL_N = 20;
export const ratingProvisional = (attempts: number) => attempts < PROVISIONAL_N;

export function eloUpdate(r: number, puzzle: number, solved: boolean, n: number): number {
  const expected = 1 / (1 + 10 ** ((puzzle - r) / 400));
  return Math.round(r + (ratingProvisional(n) ? 40 : 20) * ((solved ? 1 : 0) - expected));
}

const SEED: Record<Level, number> = { new: 300, club: 1500, strong: 2000 }; // 300: where a beginner's puzzles begin (331)
const UNSAID = 800; // nobody has said how strong they are: easy, and a stronger player climbs in a few puzzles

export async function getRating(): Promise<PuzzleRating> {
  const row = await db.settings.get('puzzleRating');
  if (row) return row.value as PuzzleRating; // any stored rating (i.e. attempts) wins over the level seed
  return { rating: (await db.settings.get('level')) ? SEED[await getLevel()] : UNSAID, n: 0 };
}

/** Which rating to ask at. Someone who says they know just the moves (290) starts at the easiest puzzles there are, a
 *  hundred points up for each one solved, faster than the rating climbs, until 800 or the rating itself. */
export async function askAt({ rating, n }: PuzzleRating): Promise<number> {
  if (!ratingProvisional(n) || (await db.settings.get('level'))?.value !== 'new') return rating;
  const rated = (await db.puzzleAttempts.orderBy('at').toArray()).filter((a) => a.ratingBefore !== undefined);
  const from = rated[0]?.ratingBefore ?? rating, step = EASIEST + 100 * rated.filter((a) => a.solved).length;
  if (from === SEED.new) return Math.max(rating, Math.min(UNSAID, step));
  if (from === UNSAID) return Math.min(rating, step); // a beginner's rating began at 800 until 331
  return rating; // it came from your games, or from another level
}
export const EASIEST = 300; // the lowest band of public/puzzles

export const saveRating = (v: PuzzleRating) => db.settings.put({ key: 'puzzleRating', value: v }).then(() => undefined);
