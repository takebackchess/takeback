import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { setLevel } from '@/lib/settings';
import type { Puzzle } from './data';
import { settlePuzzle } from './play';
import { askAt, getRating, saveRating } from './rating';

beforeEach(async () => { await Promise.all([db.settings.clear(), db.puzzleAttempts.clear()]); });
const at = async () => askAt(await getRating());
const play = (solved: boolean, i: number) => settlePuzzle({ id: `p${i}`, fen: '8/8/8/8/8/8/8/K6k w - - 0 1', moves: ['a1a2', 'h1h2'], rating: 350, themes: [] } as Puzzle, 'rated', { solved, timeMs: 1 }, i);

it('a beginner starts at the easiest puzzles and goes up only by solving, until they meet the rating (290)', async () => {
  await setLevel('new');
  expect(await at()).toBe(300);
  await play(false, 1);
  expect(await at()).toBe(300);
  await play(true, 2);
  expect(await at()).toBe(400);
  for (let i = 3; i < 12; i++) await play(true, i);
  expect(await at()).toBe(800);
});

it('a beginner is scored from where the puzzles start: a miss costs about what a right answer gives (331)', async () => {
  await setLevel('new');
  const a = await play(false, 1), b = await play(true, 2);
  expect(a!.before).toBe(300);
  expect(a!.before - a!.after).toBeLessThanOrEqual(20);
  expect(b!.after - b!.before).toBeGreaterThanOrEqual(20);
});

it('a beginner whose rating began at 800 keeps it, and is asked as before', async () => {
  await setLevel('new');
  await saveRating({ rating: 800, n: 0 });
  expect(await at()).toBe(300);
  await play(false, 1);
  expect((await getRating()).rating).toBeGreaterThan(750);
  expect(await at()).toBe(300);
});

it('every other level, none said, and a rating that came from games, is asked at as it stands', async () => {
  expect(await at()).toBe(800);
  await setLevel('club');
  expect(await at()).toBe(1500);
  await setLevel('strong');
  expect(await at()).toBe(2000);
  await setLevel('new');
  await saveRating({ rating: 1130, n: 0 });
  expect(await at()).toBe(1130);
  await play(true, 1);
  expect(await at()).toBe((await getRating()).rating);
});
