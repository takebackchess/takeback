import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { dayKey } from '@/lib/plan/day';
import { NEW_PER_DAY } from '@/lib/srs';
import type { AttemptRow, CardRow, MistakeRow } from '@/lib/types';
import { ownFirst, pickOwnFirst } from './ownFirst';

const m = (id: string, winDrop: number, tags: MistakeRow['tags'] = ['missed_fork'], fen = `${id} w - - 0 1`) => ({ id, winDrop, tags, fen, bestUci: 'e2e4' }) as MistakeRow;

it('gives your least reviewed, then costliest position of the pattern, three a day', () => {
  const all = [m('a', 20), m('b', 40), m('c', 30), m('d', 90, ['missed_pin']), m('e', 95, ['missed_fork', 'time_trouble']), m('f', 25), m('g', 99)];
  const reps = new Map([['a', 0], ['b', 2], ['c', 0], ['d', 0], ['e', 0], ['f', 5]]); // g: no card yet
  const pick = (...seen: string[]) => pickOwnFirst('missed_fork', all, reps, new Set(seen))?.id;
  expect(pick()).toBe('c');
  expect(pick('c')).toBe('a');
  expect(pick('c', 'a')).toBe('b');
  expect(pick('c', 'a', 'b')).toBeUndefined();
  expect(pickOwnFirst('back_rank', all, reps, new Set())).toBeUndefined();
});

it('does not ask the same position twice', () => {
  const all = [m('a', 20, undefined, 'x w - - 0 1'), m('b', 10, undefined, 'x w - - 4 9')];
  expect(pickOwnFirst('missed_fork', all, new Map([['a', 0], ['b', 0]]), new Set(['a']))).toBeUndefined();
});

describe('from the device', () => {
  const now = new Date(2026, 11, 22, 12).getTime();
  const card = (id: string, reps: number, more = {}) => ({ id, mistakeId: id, due: now, fsrs: { ...createStored(), reps }, ...more }) as unknown as CardRow;
  const createStored = () => ({ due: now, stability: 0, difficulty: 0, elapsed_days: 0, scheduled_days: 0, learning_steps: 0, lapses: 0, state: 0 });
  beforeEach(async () => { await Promise.all([db.mistakes, db.cards, db.puzzleAttempts, db.settings].map((t) => t.clear())); });
  const fill = async (ids: string[], reps: number) => {
    await db.mistakes.bulkAdd(ids.map((id, i) => ({ ...m(id, 50 - i), gameId: 'g', ply: i + 1 })));
    await db.cards.bulkAdd(ids.map((id) => card(id, reps)));
  };

  it('counts what was answered earlier today, so a reload does not start the three again', async () => {
    await fill(['a', 'b', 'c', 'd'], 1);
    expect((await ownFirst('missed_fork', new Set(), now))?.id).toBe('a');
    const attempt = (puzzleId: string, at: number) => db.puzzleAttempts.add({ puzzleId, mode: 'mistakes', solved: true, timeMs: 1, at } as AttemptRow);
    await attempt('a', now - 864e5); // yesterday
    expect((await ownFirst('missed_fork', new Set(), now))?.id).toBe('a');
    for (const id of ['a', 'b', 'c']) await attempt(id, now - 1000);
    expect(await ownFirst('missed_fork', new Set(), now)).toBeUndefined();
  });

  it('gives no new card past the daily limit, or in the days before a tournament', async () => {
    await fill(['a'], 0);
    expect((await ownFirst('missed_fork', new Set(), now))?.id).toBe('a');
    await db.cards.bulkAdd(Array.from({ length: NEW_PER_DAY }, (_, i) => card(`x${i}`, 1, { introducedAt: now - 1000 })));
    expect(await ownFirst('missed_fork', new Set(), now)).toBeUndefined();
    await db.cards.bulkDelete(Array.from({ length: NEW_PER_DAY }, (_, i) => `x${i}`));
    await db.settings.put({ key: 'tournaments', value: [{ id: 't', start: dayKey(now + 864e5), days: 1, name: '', prep: [] }] });
    expect(await ownFirst('missed_fork', new Set(), now)).toBeUndefined();
    await db.cards.update('a', { 'fsrs.reps': 1 } as never); // reviewed before: no new card
    expect((await ownFirst('missed_fork', new Set(), now))?.id).toBe('a');
  });
});
