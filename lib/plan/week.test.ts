import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/lib/db';
import type { AttemptRow } from '@/lib/types';
import { recordEndgame } from '@/lib/endgames/progress';
import { saveSelf } from '@/lib/review/self';
import { addWorkTime, isRest, loadWeek, loadWeekDays, markDone, SESSION_MS, TRAINING, weekSessions, weekStart } from './week';

const at = (d: number, h = 12) => new Date(2026, 10, d, h).getTime(); // November 2026: the 23rd is a Monday
const NOW = at(27, 20); // Friday

beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); });

describe('weekStart', () => {
  it('is Monday midnight, also on a Sunday and on Monday itself', () => {
    expect(weekStart(NOW)).toBe(new Date(2026, 10, 23).getTime());
    expect(weekStart(at(29))).toBe(new Date(2026, 10, 23).getTime());
    expect(weekStart(at(30, 0))).toBe(new Date(2026, 10, 30).getTime());
  });
});

describe('weekSessions', () => {
  it('counts a day with the plan done, or with 15 minutes of work added up', () => {
    const work = [{ at: at(23, 9), ms: SESSION_MS / 2 }, { at: at(23, 21), ms: SESSION_MS / 2 }, { at: at(24), ms: SESSION_MS - 1 }];
    expect(weekSessions(work, [])).toBe(1);
    expect(weekSessions(work, ['2026-11-24', '2026-11-23'])).toBe(2); // a day counts once
  });
  it('is not reset by a rest day', () => {
    expect(weekSessions([{ at: at(23), ms: SESSION_MS }, { at: at(25), ms: SESSION_MS }], [])).toBe(2);
  });
});

describe('loadWeek', () => {
  it("reads this week's work and finished days, not last week's", async () => {
    const att = (t: number, timeMs: number) => ({ puzzleId: 'p', mode: 'rated', solved: true, timeMs, at: t }) as AttemptRow;
    await db.puzzleAttempts.bulkAdd([att(at(24), 20 * 60_000), att(at(20), 20 * 60_000) /* last week */]);
    await db.puzzleRuns.add({ mode: 'storm', score: 1, misses: 0, combo: 0, solves: [], at: at(26), durationMs: 5 * 60_000 }); // too short alone
    await markDone(at(25));
    await markDone(at(19)); // last week
    expect(await loadWeek(NOW)).toBe(2);
  });
  it("lists the week's days from Monday, each with its work and whether it counts as a session", async () => {
    await addWorkTime(10 * 60_000, at(24), 'desk');
    await markDone(at(25));
    const { days } = await loadWeekDays(NOW);
    expect(days.map((d) => d.day)).toEqual(['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29']);
    expect(days[1]).toEqual({ day: '2026-11-24', ms: 10 * 60_000, session: false });
    expect(days[2]).toEqual({ day: '2026-11-25', ms: 0, session: true }); // the plan done
  });
});

// U10: the tester's Monday 30 November 2026, looked at on Tuesday 1 December
describe("a full evening (U10)", () => {
  const mon = (h: number, m = 0) => new Date(2026, 10, 30, h, m).getTime();
  const TUE = new Date(2026, 11, 1, 9).getTime();
  const a = (t: number, mode: AttemptRow['mode'], timeMs?: number) => ({ puzzleId: `p${t}`, mode, solved: true, at: t, ...(timeMs !== undefined && { timeMs }) }) as AttemptRow;
  // what the rows record: the seconds to each answer, not the reading, the lines and the tablebase moves around them
  const evening = [
    ...[0, 2, 4, 6, 8].map((m) => a(mon(19, m), 'rated', 35_000)), // rated puzzles
    a(mon(19, 15), 'mistakes', 20_000), a(mon(19, 16), 'repertoire', 8_000), a(mon(19, 17), 'critical', 25_000), // Due today
    a(mon(19, 40), 'deep', 150_000), a(mon(19, 55), 'deep', 140_000), // deep exercises
    ...[0, 2, 4, 6].map((m) => a(mon(20, 10 + m), 'threat', 20_000)), // a threat drill
    ...[0, 1, 2].map((m) => a(mon(22, m), 'rated', 30_000)), // three on the phone
  ];
  const endgames = async () => { await recordEndgame('phil-1', true, mon(19, 25)); await recordEndgame('phil-1', true, mon(20, 30)); }; // passed, then the Philidor drill

  it('was under 15 minutes by the rows alone: one card kept one review, and only answer times counted', async () => {
    await db.puzzleAttempts.bulkAdd(evening);
    await endgames();
    expect(weekStart(TUE)).toBe(new Date(2026, 10, 30).getTime());
    expect(await loadWeek(TUE)).toBe(0);
  });
  it('counts once the time on the training pages is in', async () => {
    await db.puzzleAttempts.bulkAdd(evening);
    await endgames();
    await addWorkTime(50 * 60_000, mon(21), 'desk');
    await addWorkTime(3 * 60_000, mon(22, 5), 'phone');
    expect(await loadWeek(TUE)).toBe(1);
    expect(await loadWeek(new Date(2026, 11, 7, 9).getTime())).toBe(0); // next week starts afresh
  });
  it('a row with no time adds nothing instead of voiding the day', async () => {
    await db.puzzleAttempts.bulkAdd([a(mon(19), 'deep', SESSION_MS), a(mon(20), 'threat')]);
    expect(await loadWeek(TUE)).toBe(1);
  });
  it('counts a self-review and a prep sheet', async () => {
    await saveSelf('g1', [], {}, mon(19));
    await db.settings.put({ key: 'prep:x', value: { event: 'Open', name: 'rival', at: mon(20), sides: [] } });
    expect(await loadWeek(TUE)).toBe(1);
  });
  it('guesses a time only for a day the clock knows nothing of', async () => {
    const memory = (at: number) => db.memoryRuns.add({ at } as never);
    await memory(mon(10));
    await memory(TUE);
    await addWorkTime(60_000, TUE, 'a');
    expect((await loadWeekDays(TUE)).days.slice(0, 2).map((d) => d.ms)).toEqual([180_000, 60_000]);
  });
  it("adds each device's clock for a day, and keeps the larger of clock and rows", async () => {
    await addWorkTime(SESSION_MS / 2, mon(19), 'a');
    await addWorkTime(SESSION_MS / 2, mon(20), 'a');
    expect(await loadWeek(TUE)).toBe(1);
    expect(weekSessions([{ at: mon(19), ms: SESSION_MS - 1 }], [], { '2026-11-30': SESSION_MS - 1 })).toBe(0); // they overlap: no sum
  });
});

describe('TRAINING', () => {
  it('is the training pages, with or without a locale', () => {
    for (const p of ['/puzzles', '/puzzles/deep', '/ru/due', '/games/abc', '/es/games/abc', '/prep', '/memory']) expect(TRAINING.test(p)).toBe(true);
    for (const p of ['/', '/de', '/plan', '/plan/run', '/games', '/settings', '/profile', '/puzzlesx']) expect(TRAINING.test(p)).toBe(false);
  });
});

describe('a rest day', () => {
  const week = (today: number, done = 0) => ({ ms: [0, 0, done, 0, 0, 0, 0], today, training: [1, 5] });
  it('is a day left out of the training days, until a minute is done on it', () => {
    expect(isRest(week(3))).toBe(true);
    expect(isRest(week(5))).toBe(false);
    expect(isRest(week(3, 59_999))).toBe(true);
    expect(isRest(week(3, 60_000))).toBe(false);
  });
});
