import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { answeredMeanwhile, askedFrom, attemptedIds, dueCards, isDue, recordAttempt, reviewCard, reviewStored, syncCards } from '@/lib/srs';
import { forgetServerTime, noteServerTime } from '@/lib/serverTime';
import { nextReview } from '@/lib/puzzles/play';
import type { MistakeRow, StoredCard } from '@/lib/types';
import { State } from 'ts-fsrs';

const m = (id: string, bestUci?: string): MistakeRow =>
  ({ id, gameId: 'g', ply: 1, fen: id, playedUci: 'a2a3', bestUci, tags: [], winDrop: 30, phase: 'opening', cls: 'blunder' });
const NOW = 1_800_000_000_000;
const DAY = 86_400_000;

beforeEach(async () => {
  forgetServerTime();
  await Promise.all(db.tables.map((t) => t.clear()));
  await db.mistakes.bulkAdd([m('g:1', 'e2e4'), m('g:2', 'd2d4'), m('g:3')]);
});

describe('srs', () => {
  it('syncCards adds one card per mistake with a best move, idempotently', async () => {
    expect(await syncCards(NOW)).toBe(2);
    expect(await syncCards(NOW)).toBe(0);
    expect(await Promise.all([syncCards(NOW), syncCards(NOW)])).toEqual([0, 0]);
  });

  it('syncCards makes no card from a mistake made in time trouble', async () => {
    await db.mistakes.add({ ...m('g:4', 'e2e4'), tags: ['time_trouble'] });
    expect(await syncCards(NOW)).toBe(2);
    expect(await db.cards.get('g:4')).toBeUndefined();
  });

  it('dueCards makes the cards of newly analysed mistakes, so the home and plan counts match /puzzles', async () => {
    expect((await dueCards(NOW)).map((d) => d.card.id)).toEqual(['g:1', 'g:2']);
  });

  it('dueCards gives no cards from a game waiting for your own review', async () => {
    await db.games.add({ id: 'g', analysis: 'done', importedAt: Date.now() + 1000 } as import('@/lib/types').GameRow);
    await db.settings.bulkPut([{ key: 'selfReview', value: true }, { key: 'selfReviewSince', value: Date.now() }]);
    expect(await dueCards(NOW)).toHaveLength(0);
    await db.settings.put({ key: 'selfreview:g', value: { marked: [], at: 1 } });
    expect(await dueCards(NOW)).toHaveLength(2);
  });

  it('dueCards skips cards whose mistake is gone', async () => {
    await syncCards(NOW);
    expect(await dueCards(NOW)).toHaveLength(2);
    await db.mistakes.delete('g:1');
    expect((await dueCards(NOW)).map((d) => d.card.id)).toEqual(['g:2']);
  });

  it('reviewCard: solved pushes the card out of the due list', async () => {
    await syncCards(NOW);
    const c = await reviewCard('g:1', true, NOW);
    expect(c.due).toBeGreaterThan(NOW);
    expect(c.due).toBe(c.fsrs.due);
    expect((await dueCards(NOW)).map((d) => d.card.id)).toEqual(['g:2']);
  });

  it('reviewCard: failed is due the next day; lapses only after a success', async () => {
    await syncCards(NOW);
    const a = await reviewCard('g:1', false, NOW);
    expect(a.due).toBe(new Date(NOW).setHours(24, 0, 0, 0));
    expect(a.fsrs.reps).toBe(1);
    expect(a.fsrs.lapses).toBe(0);
    await reviewCard('g:2', true, NOW);
    await reviewCard('g:2', true, NOW + 3 * DAY);
    const b = await reviewCard('g:2', false, NOW + 30 * DAY);
    expect(b.fsrs.reps).toBe(3);
    expect(b.fsrs.lapses).toBe(1);
    expect(b.due - (NOW + 30 * DAY)).toBeLessThanOrEqual(2 * DAY);
  });

  it('caps new cards at 10 a day, counting cards first reviewed today', async () => {
    await db.mistakes.clear();
    await db.mistakes.bulkAdd(Array.from({ length: 15 }, (_, i) => m(`n:${String(i).padStart(2, '0')}`, 'e2e4')));
    await syncCards(NOW);
    const due = await dueCards(NOW);
    expect(due.map((d) => d.card.id)).toEqual(Array.from({ length: 10 }, (_, i) => `n:${String(i).padStart(2, '0')}`));
    const reviewed = due.slice(0, 3).map((d) => d.card.id);
    for (const id of reviewed) expect((await reviewCard(id, true, NOW)).introducedAt).toBe(NOW);
    const later = await dueCards(NOW + 5 * 60_000);
    expect(later).toHaveLength(7);
    expect(later.some((d) => reviewed.includes(d.card.id))).toBe(false);
    const tomorrow = new Date(NOW).setHours(24, 0, 0, 0) + DAY; // well past the learning steps
    expect((await dueCards(tomorrow)).filter((d) => d.card.fsrs.reps === 0)).toHaveLength(10);
  });

  it('a device whose clock is days behind asks no card reviewed an hour ago, and shortens no date (241)', async () => {
    await syncCards(NOW);
    let c = await reviewCard('g:1', true, NOW);
    for (let i = 0; i < 3; i++) c = await reviewCard('g:1', true, c.due);
    const last = c.fsrs.last_review!;
    for (const behind of [2, 5]) {
      const now = last + 3_600_000 - behind * DAY;
      noteServerTime(new Date(Date.now() + behind * DAY).toUTCString()); // the server knows the true time
      expect((await dueCards(now)).some((d) => d.card.id === 'g:1')).toBe(false);
      forgetServerTime(); // and offline nothing is said against the card either
      expect((await dueCards(now)).some((d) => d.card.id === 'g:1')).toBe(false);
    }
    expect((await reviewCard('g:1', true, last - 2 * DAY)).due).toBeGreaterThanOrEqual(c.due);
  });

  it('a visit with the clock a year ahead: the cards it answered come back now, new ones still come, and no answer is lost', async () => {
    noteServerTime(new Date().toUTCString());
    await db.mistakes.bulkAdd(Array.from({ length: 15 }, (_, i) => m(`n:${String(i).padStart(2, '0')}`, 'e2e4')));
    const ahead = NOW + 365 * DAY;
    const answered = (await dueCards(ahead)).map((d) => d.card.id);
    for (const id of answered) await reviewCard(id, true, ahead);
    const before = await db.cards.toArray();
    const due = await dueCards(NOW);
    expect(due.filter((d) => d.card.fsrs.reps > 0).map((d) => d.card.id).sort()).toEqual([...answered].sort());
    expect(due.filter((d) => d.card.fsrs.reps === 0)).toHaveLength(7); // all the others
    expect(await db.cards.toArray()).toEqual(before); // looking changes nothing: today's clock may be the wrong one
    const c = await reviewCard(answered[0], true, NOW);
    expect([c.fsrs.reps, c.fsrs.last_review]).toEqual([2, NOW]);
    expect(c.due - NOW).toBeLessThan(60 * DAY);
    expect((await dueCards(NOW)).some((d) => d.card.id === answered[0])).toBe(false);
  });

  it('a last review a few hours ahead (another device\'s clock) is believed as before', async () => {
    await syncCards(NOW);
    const c = await reviewCard('g:1', true, NOW + 5 * 3_600_000);
    expect((await dueCards(NOW)).map((d) => d.card.id)).toEqual(['g:2']);
    expect((await reviewCard('g:1', true, NOW)).fsrs.last_review).toBe(c.fsrs.last_review);
  });

  it('a drill position answered in another tab while it was on the board here counts once (183)', async () => {
    await syncCards(NOW);
    const answer = (at: number, timeMs: number) => recordAttempt({ puzzleId: 'g:1', mode: 'critical', solved: false, timeMs, at });
    await answer(NOW, 5000);
    const card = await db.cards.get('g:1');
    await answer(NOW + 60_000, 90_000); // on the board since before the first answer
    expect([await db.puzzleAttempts.count(), await db.cards.get('g:1')]).toEqual([1, card]);
    await answer(NOW + 90_000, 20_000); // shown after it: a new try, counted as ever
    expect([await db.puzzleAttempts.count(), (await db.cards.get('g:1'))?.fsrs.reps]).toEqual([2, 2]);
    await answer(NOW + DAY, DAY); // a board left open overnight is the new day's answer
    expect(await db.puzzleAttempts.count()).toBe(3);
    // a last review dated ahead by a wrong clock blocks nothing
    noteServerTime(new Date().toUTCString());
    await reviewCard('g:2', true, NOW + 365 * DAY);
    expect(await answeredMeanwhile('g:2', 5000, NOW)).toBe(false);
    expect(await answeredMeanwhile('no card', 5000, NOW)).toBe(false);
  });

  it('records attempts and lists attempted puzzle ids', async () => {
    await recordAttempt({ puzzleId: 'p1', mode: 'rated', solved: true, timeMs: 5, at: NOW });
    await recordAttempt({ puzzleId: 'p1', mode: 'rated', solved: false, timeMs: 5, at: NOW });
    expect([...(await attemptedIds())]).toEqual(['p1']);
  });
});

it('a miss just after midnight on the day clocks go back is due the next day, not the same one', async () => {
  const tz = process.env.TZ;
  process.env.TZ = 'Europe/Berlin';
  try {
    const now = new Date(2026, 9, 25, 0, 30).getTime(); // a 25-hour day
    expect(new Date(now).getTimezoneOffset()).toBe(-120);
    expect(reviewStored(undefined, false, now).due).toBe(new Date(2026, 9, 26).getTime());
  } finally {
    if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
  }
});

it('144: a card is asked from the start of its day, whatever hour is stored', async () => {
  const evening = new Date(2026, 11, 29, 19, 35).getTime();
  const card = { due: evening, last_review: evening - 9 * DAY, scheduled_days: 9, reps: 2 } as StoredCard;
  const day = new Date(evening).setHours(0, 0, 0, 0);
  expect(askedFrom(card, NOW)).toBe(day);
  expect(isDue(card, day - 60_000)).toBe(false);
  expect(isDue(card, day)).toBe(true);
});

it('415: a position answered today, right or wrong, is not asked again before tomorrow', async () => {
  const at = new Date(2026, 11, 28, 20, 0).getTime(), tomorrow = new Date(at).setHours(24, 0, 0, 0);
  const asked = async (now: number) => (await dueCards(now)).map((d) => d.card.id);
  await syncCards(at);
  const missed = await reviewCard('g:1', false, at);
  await reviewCard('g:2', true, at);
  expect(missed.fsrs.state).not.toBe(State.Review); // a missed endgame still reads as being learned
  expect(await asked(at + 60 * 60_000)).toEqual([]);
  expect(await asked(tomorrow - 1)).toEqual([]);
  expect(await nextReview(at + 60 * 60_000)).toBe(tomorrow);
  expect(await asked(tomorrow)).toEqual(['g:1']);
});

it('415: a card stored with a wait of minutes, before waits were whole days, keeps the same rule', async () => {
  const at = new Date(2026, 11, 28, 20, 0).getTime(), tomorrow = new Date(at).setHours(24, 0, 0, 0);
  await syncCards(at);
  const c = (await db.cards.get('g:1'))!;
  await db.cards.put({ ...c, due: at + 60_000, fsrs: { ...c.fsrs, due: at + 60_000, last_review: at, reps: 1, state: State.Learning } });
  expect((await dueCards(at + 10 * 60_000)).map((d) => d.card.id)).toEqual(['g:2']); // the new one
  await reviewCard('g:2', true, at);
  expect(await nextReview(at + 10 * 60_000)).toBe(tomorrow);
  expect((await dueCards(tomorrow)).map((d) => d.card.id)).toEqual(['g:1']);
});
