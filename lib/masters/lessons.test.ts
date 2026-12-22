import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import classics from '../../public/masters/classics.json';
import { GAME_LESSONS, frames, loadProgress, numbered, saveProgress } from './lessons';

it('has a lesson for every classic', () => {
  expect([...GAME_LESSONS].sort()).toEqual(classics.games.map((g) => g.id).sort());
});

it('plays a line off the game and prints it with its numbers', () => {
  const opera = classics.games[0].moves;
  const line = frames(opera, 7, ['dxe5', 'Qxd8+']);
  expect(line.map((f) => f.san)).toEqual([undefined, 'dxe5', 'Qxd8+']);
  expect(line[0].last).toEqual(['d4', 'e5']);
  expect(line[2].last).toEqual(['d1', 'd8']);
  expect(numbered(7, ['dxe5', 'Qxd8+', 'Kxd8'])).toEqual(['4... dxe5', '5. Qxd8+', 'Kxd8']);
});

it('keeps where you are in a lesson', async () => {
  expect(await loadProgress('opera')).toBeUndefined();
  await saveProgress('opera', { at: 5, total: 14, found: { 4: 'first' } });
  expect(await loadProgress('opera')).toEqual({ at: 5, total: 14, done: false, found: { 4: 'first' } });
});
