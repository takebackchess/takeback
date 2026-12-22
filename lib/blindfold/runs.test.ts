import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { db } from '@/lib/db';
import type { BlindfoldRunRow } from '@/lib/types';
import { levelStats, recordBlindfold } from './runs';
import { currentStage, STAGES } from './stages';

beforeEach(() => db.blindfoldRuns.clear());

it('levelStats counts a stage\'s runs and passes, the ones from before the course included', async () => {
  expect(await levelStats(1)).toEqual({ runs: 0, passes: 0 });
  await recordBlindfold({ level: 1, result: 'fail', score: 12, peeks: 0, at: 1 });
  await recordBlindfold({ level: 1, result: 'pass', score: 19, peeks: 0, at: 2 }); // of 20, as the first version scored it
  expect(await levelStats(1)).toEqual({ runs: 2, passes: 1 });
});

it('every stored id has one stage', () => {
  expect(STAGES.map((s) => s.id).toSorted()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

it('currentStage: the last stage practised, or the next one not passed after a pass', () => {
  const run = (level: BlindfoldRunRow['level'], result: BlindfoldRunRow['result'], at: number) => ({ level, result, at });
  expect(currentStage([]).slug).toBe('board');
  expect(currentStage([run(1, 'fail', 1)]).slug).toBe('board');
  expect(currentStage([run(1, 'pass', 1)]).slug).toBe('lines');
  // stages passed before are stepped over; the order of the rows does not matter
  expect(currentStage([run(1, 'pass', 3), run(6, 'pass', 1)]).slug).toBe('knight');
  // a jump ahead counts as where you are
  expect(currentStage([run(1, 'pass', 1), run(3, 'fail', 2)]).slug).toBe('puzzles');
  expect(currentStage([run(4, 'pass', 1)]).slug).toBe('games');
  expect(currentStage([run(5, 'win', 1)]).slug).toBe('games');
});
