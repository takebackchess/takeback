import type { PuzzleRunRow } from '@/lib/types';

export const ghostAt = (solves: number[], elapsedMs: number) => solves.filter((t) => t <= elapsedMs).length; // order-independent

export const pickGhost = (rows: PuzzleRunRow[]) =>
  rows.filter((r) => r.mode !== 'streak').sort((a, b) => b.score - a.score || a.at - b.at)[0];
