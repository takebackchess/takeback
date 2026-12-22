import { bandOf } from '@/lib/puzzles/data';

export const startRating = (mode: 'streak' | 'storm' | 'race', puzzleRating: number) =>
  Math.max(600, bandOf(puzzleRating) - (mode === 'streak' ? 300 : 500));

export const ladder = (start: number, n: number) => Math.min(3000, start + 50 * n);
