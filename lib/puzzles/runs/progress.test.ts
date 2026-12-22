import { expect, it } from 'vitest';
import { dailyBests, runTrend } from './progress';
import type { PuzzleRunRow } from '@/lib/types';

const DAY = 864e5;
const NOW = new Date(2026, 10, 26, 18).getTime();
const run = (mode: PuzzleRunRow['mode'], score: number, daysAgo: number): PuzzleRunRow =>
  ({ mode, score, misses: 0, combo: 0, solves: [], at: NOW - daysAgo * DAY, durationMs: 1 });

it('keeps the best score per day for one mode, oldest first', () => {
  const runs = [run('storm', 12, 0), run('storm', 20, 0), run('storm', 9, 3), run('streak', 40, 0)];
  expect(dailyBests(runs, 'storm')).toEqual([{ day: '2026-11-23', best: 9, runs: 1 }, { day: '2026-11-26', best: 20, runs: 2 }]);
  expect(dailyBests(runs, 'race')).toEqual([]);
});

it('compares the last 7 days with the runs before them', () => {
  const runs = [run('storm', 10, 20), run('storm', 14, 10), run('storm', 15, 2), run('storm', 16, 1), run('streak', 5, 1)];
  expect(runTrend(runs, 'storm', NOW)).toEqual({ best: 16, avg: 15.5, delta: 3.5 });
  expect(runTrend(runs, 'streak', NOW)).toEqual({ best: 5, avg: 5, delta: undefined }); // nothing earlier to compare with
  expect(runTrend([run('storm', 10, 20)], 'storm', NOW)).toEqual({ best: 10, avg: undefined, delta: undefined });
  expect(runTrend([], 'race', NOW)).toEqual({ best: undefined, avg: undefined, delta: undefined });
});
