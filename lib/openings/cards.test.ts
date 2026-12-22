import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { currentCards, dueLines, loadCards, reviewLine, type RepLine } from './repertoire';

// a card is learnt for one move: when the line asks for another, it starts over, and the first one's schedule is kept
const ID = 'white:start', DAY = 864e5, now = new Date(2026, 11, 2, 12).getTime();
const line = (answer: string, more: Partial<RepLine> = {}) => ({ id: ID, answer, ...more }) as RepLine;
const cards = async (l: RepLine) => currentCards([l], await loadCards());
beforeEach(async () => { await db.settings.clear(); await db.puzzleAttempts.clear(); });

it('a line that now asks for another move is new again, and going back finds the old schedule', async () => {
  await reviewLine(line('e2e4'), true, 0, now);
  await reviewLine(line('e2e4'), true, 0, now + DAY);
  const e4 = (await cards(line('e2e4')))[ID];
  expect(dueLines([line('e2e4')], await cards(line('e2e4')), now + DAY)).toEqual([]);
  expect((await cards(line('d2d4')))[ID]).toBeUndefined();
  expect(dueLines([line('d2d4')], await cards(line('d2d4')), now + DAY)).toHaveLength(1);

  await reviewLine(line('d2d4'), false, 0, now + 2 * DAY);
  expect((await cards(line('d2d4')))[ID]).toMatchObject({ reps: 1, answer: 'd2d4', introducedAt: now + 2 * DAY });
  expect((await cards(line('e2e4')))[ID]).toMatchObject({ reps: 2, due: e4.due, introducedAt: now });
  await reviewLine(line('e2e4'), true, 0, now + 3 * DAY);
  expect((await cards(line('e2e4')))[ID].reps).toBe(3);
  expect((await cards(line('d2d4')))[ID].reps).toBe(1); // and the other way round
  expect(await db.puzzleAttempts.count()).toBe(4);
});

it('a card from before answers were kept holds its schedule, unless the rule itself changed the line', async () => {
  const old = { due: now + 60 * DAY, reps: 5, stability: 60, difficulty: 5, elapsed_days: 0, scheduled_days: 60, learning_steps: 0, lapses: 0, state: 2, last_review: now, introducedAt: now - 90 * DAY };
  await db.settings.put({ key: `repertoire:${ID}`, value: old });
  expect(dueLines([line('e2e4')], await cards(line('e2e4')), now)).toEqual([]);
  const flipped = line('d2d4', { was: 'e2e4' });
  expect(dueLines([flipped], await cards(flipped), now)).toHaveLength(1);
  await reviewLine(flipped, true, 0, now);
  expect((await cards(line('e2e4')))[ID]).toMatchObject({ reps: 5, due: old.due }); // kept, not overwritten
});

it("a file's other move here is no change of answer", async () => {
  await reviewLine(line('c2c4'), true, 0, now);
  expect((await cards(line('g1f3', { alts: ['c2c4'] })))[ID]?.reps).toBe(1);
});
