import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { attemptedIds, dueCards, recordAttempt, reviewCard, reviewDaily, syncCards } from '@/lib/srs';
import type { MistakeRow } from '@/lib/types';

const m = (id: string, bestUci?: string): MistakeRow =>
  ({ id, gameId: 'g', ply: 1, fen: id, playedUci: 'a2a3', bestUci, tags: [], winDrop: 30, phase: 'opening', cls: 'blunder' });
const NOW = 1_800_000_000_000;
const DAY = 86_400_000;

beforeEach(async () => {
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

  it('reviewCard: failed is due within a day; lapses only after a success', async () => {
    await syncCards(NOW);
    const a = await reviewCard('g:1', false, NOW);
    expect(a.due - NOW).toBeLessThanOrEqual(DAY);
    expect(a.fsrs.reps).toBe(1);
    expect(a.fsrs.lapses).toBe(0);
    await reviewCard('g:2', true, NOW);
    await reviewCard('g:2', true, NOW + DAY); // learning step -> Review state
    const b = await reviewCard('g:2', false, NOW + 30 * DAY);
    expect(b.fsrs.reps).toBe(3);
    expect(b.fsrs.lapses).toBe(1);
    expect(b.due - (NOW + 30 * DAY)).toBeLessThanOrEqual(DAY);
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
    expect(reviewDaily(undefined, false, now).due).toBe(new Date(2026, 9, 26).getTime());
  } finally {
    if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
  }
});
