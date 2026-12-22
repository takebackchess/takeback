import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { recordAttempt, syncCards } from '@/lib/srs';
import type { AttemptRow, MistakeRow } from '@/lib/types';
import { dueFirst, timetable } from './again';

const at = (d: number, h = 12) => new Date(2026, 10, d, h).getTime();
const a = (puzzleId: string, solved: boolean, t: number, mode: AttemptRow['mode'] = 'defence') => ({ puzzleId, mode, solved, timeMs: 1, at: t }) as AttemptRow;
const ask = (tries: AttemptRow[], now: number, mode: AttemptRow['mode'] = 'defence', rests?: number) => {
  const { rest, due } = timetable(mode, tries, [], now, rests);
  return { rest: [...rest], due: [...due] };
};

describe('timetable', () => {
  it('a miss is back the next day, whatever the hour, and not the same day', () => {
    expect(ask([a('x', false, at(1, 20))], at(1, 23))).toEqual({ rest: ['x'], due: [] });
    expect(ask([a('x', false, at(1, 20))], at(2, 8))).toEqual({ rest: [], due: ['x'] });
  });
  it('solved after a miss it waits longer each time, and comes back', () => {
    const tries = [a('x', false, at(1)), a('x', true, at(2))];
    expect(ask(tries, at(3)).rest).toEqual(['x']);
    expect(ask(tries, at(25)).due).toEqual(['x']);
    expect(ask([...tries, a('x', true, at(8))], at(13)).rest).toEqual(['x']);
  });
  it('solved with no miss it rests 30 days, then is an ordinary position again; a critical moment is done for good', () => {
    const tries = [a('x', true, at(1))];
    expect(ask(tries, at(25)).rest).toEqual(['x']);
    expect(ask(tries, at(40))).toEqual({ rest: [], due: [] });
    expect(ask(tries, at(400), 'critical', Infinity).rest).toEqual(['x']);
  });
  it('a best move found in one drill counts in the others; spotting the threat is another question', () => {
    const tries = [a('x', true, at(5), 'clock')];
    expect(ask(tries, at(6), 'defence').rest).toEqual(['x']);
    expect(ask(tries, at(6), 'threat').rest).toEqual([]);
    expect(ask([a('x', false, at(5), 'threat')], at(6), 'defence').due).toEqual([]);
  });
});

it('dueFirst keeps the order otherwise', () => {
  expect(dueFirst([{ id: 'a' }, { id: 'b' }, { id: 'c' }], new Set(['c'])).map((x) => x.id)).toEqual(['c', 'a', 'b']);
});

describe('one schedule per position', () => {
  const mistake = (id: string, fen: string) => ({ id, gameId: id, ply: 1, fen, bestUci: 'e2e4', tags: [], winDrop: 30 }) as unknown as MistakeRow;
  beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); });
  it("a drill's answer moves the position's mistake card, and the card of the same position from another game", async () => {
    await db.mistakes.bulkAdd([mistake('a', 'P w - - 0 1'), mistake('b', 'P w - - 3 9'), mistake('c', 'Q w - - 0 1')]);
    await syncCards(at(1));
    await recordAttempt(a('a', true, at(2)));
    const [x, y, z] = await db.cards.bulkGet(['a', 'b', 'c']);
    expect(x!.due).toBeGreaterThan(at(2));
    expect([y!.due, y!.fsrs.reps]).toEqual([x!.due, 1]);
    expect(z!.fsrs.reps).toBe(0);
    // and the drills then leave it alone until the card is due
    expect([...timetable('positional', [], await db.cards.toArray(), at(2) + 1).rest].sort()).toEqual(['a', 'b']);
  });
  it("keeps an answer whose time is before the card's last review (two devices' clocks)", async () => {
    await db.mistakes.add(mistake('a', 'P w - - 0 1'));
    await syncCards(at(1));
    await recordAttempt(a('a', true, at(5)));
    await recordAttempt(a('a', true, at(2)));
    expect(await db.puzzleAttempts.count()).toBe(2);
  });
  it('spotting a threat leaves the card as it is, and a position with no card is only recorded', async () => {
    await db.mistakes.add(mistake('a', 'P w - - 0 1'));
    await syncCards(at(1));
    await recordAttempt(a('a', true, at(2), 'threat'));
    await recordAttempt(a('none', true, at(2)));
    expect((await db.cards.get('a'))!.fsrs.reps).toBe(0);
    expect(await db.puzzleAttempts.count()).toBe(2);
  });
});
