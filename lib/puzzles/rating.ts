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

const SEED: Record<Level, number> = { new: 800, club: 1500, strong: 2000 };

export async function getRating(): Promise<PuzzleRating> {
  const row = await db.settings.get('puzzleRating');
  if (row) return row.value as PuzzleRating; // any stored rating (i.e. attempts) wins over the level seed
  // nobody has said how strong they are: start easy, a stronger player climbs in a few puzzles
  return { rating: SEED[(await db.settings.get('level')) ? await getLevel() : 'new'], n: 0 };
}

export const saveRating = (v: PuzzleRating) => db.settings.put({ key: 'puzzleRating', value: v }).then(() => undefined);
