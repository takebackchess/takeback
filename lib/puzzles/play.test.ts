import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { setLevel } from '@/lib/settings';
import { syncCards } from '@/lib/srs';
import { getRating } from './rating';
import { nextReview, settleLessonMistake, settleMistake, settlePuzzle } from './play';

const NOW = 1_800_000_000_000;
const mistake = (id: string) =>
  ({ id, gameId: 'g', ply: 1, fen: id, playedUci: 'a2a3', bestUci: 'e2e4', tags: [], winDrop: 30, phase: 'opening', cls: 'blunder' }) as const;
const puzzle = (id: string, rating: number) => ({ id, rating, fen: 'x', moves: ['a7a6', 'e2e4'], themes: [] });

beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); await setLevel('club'); }); // a club player starts at 1500

describe('settlePuzzle', () => {
  it('updates the rating and records the attempt with before/after', async () => {
    expect(await settlePuzzle(puzzle('p1', 1500), 'rated', { solved: true, timeMs: 900 }, 7)).toEqual({ before: 1500, after: 1520 });
    expect(await getRating()).toEqual({ rating: 1520, n: 1 });
    expect(await settlePuzzle(puzzle('p2', 1520), 'theme', { solved: false, timeMs: 1 }, 8)).toEqual({ before: 1520, after: 1500 });
    expect(await db.puzzleAttempts.toArray()).toMatchObject([
      { puzzleId: 'p1', mode: 'rated', solved: true, timeMs: 900, ratingBefore: 1500, ratingAfter: 1520, at: 7 },
      { puzzleId: 'p2', mode: 'theme', solved: false, timeMs: 1, ratingBefore: 1520, ratingAfter: 1500, at: 8 },
    ]);
  });

  it('records how far into the line you got', async () => {
    await settlePuzzle(puzzle('p1', 1500), 'rated', { solved: false, timeMs: 1, partial: true, depth: 1, of: 3 }, 7);
    await settlePuzzle(puzzle('p2', 1500), 'rated', { solved: true, timeMs: 1 }, 8);
    const [a, b] = await db.puzzleAttempts.toArray();
    expect([a.depth, a.of, b.depth, b.of]).toEqual([1, 3, undefined, undefined]);
  });
});

describe('settleMistake', () => {
  it('reviews the card and records an unrated attempt', async () => {
    await db.mistakes.add({ ...mistake('g:1'), tags: [] });
    await syncCards(NOW);
    await settleMistake('g:1', { solved: true, timeMs: 5 }, NOW);
    expect((await db.cards.get('g:1'))!.due).toBeGreaterThan(NOW);
    expect(await db.puzzleAttempts.toArray()).toMatchObject([{ puzzleId: 'g:1', mode: 'mistakes', solved: true, timeMs: 5, at: NOW }]);
    expect(await getRating()).toEqual({ rating: 1500, n: 0 });
  });

  it('a slip later in the line reviews as Hard: no lapse after a success, sooner than Good', async () => {
    const DAY = 86_400_000;
    for (const id of ['g:1', 'g:2']) await db.mistakes.add({ ...mistake(id), tags: [] });
    await syncCards(NOW);
    for (const id of ['g:1', 'g:2']) { await settleMistake(id, { solved: true, timeMs: 5 }, NOW); await settleMistake(id, { solved: true, timeMs: 5 }, NOW + DAY); }
    const at = NOW + 30 * DAY;
    await settleMistake('g:1', { solved: false, partial: true, timeMs: 5 }, at);
    await settleMistake('g:2', { solved: true, timeMs: 5 }, at);
    const [hard, good] = await db.cards.bulkGet(['g:1', 'g:2']);
    expect(hard!.fsrs.lapses).toBe(0);
    expect(hard!.due).toBeGreaterThan(at + DAY);
    expect(hard!.due).toBeLessThan(good!.due);
    expect((await db.puzzleAttempts.where('puzzleId').equals('g:1').last())!.solved).toBe(false);
  });
});

describe('nextReview', () => {
  const DAY = 86_400_000;
  const card = (id: string, due: number, reps = 1) => ({ id, mistakeId: id, due, fsrs: { due, reps } as never });

  it('is the earliest future due time among cards with a mistake; orphans and past cards are skipped', async () => {
    expect(await nextReview(NOW)).toBeUndefined();
    await db.mistakes.add({ ...mistake('valid'), tags: [] });
    await db.cards.bulkAdd([card('orphan', NOW - DAY), card('gone', NOW + DAY), card('valid', NOW + 2 * DAY)]);
    expect(await nextReview(NOW)).toBe(new Date(NOW + 2 * DAY).setHours(0, 0, 0, 0));
  });

  it('names the start of the day a card is asked from, not its hour (249)', async () => {
    const at = new Date(2026, 5, 13, 23, 59).getTime(), due = new Date(2026, 5, 14, 20).getTime();
    await db.mistakes.add({ ...mistake('valid'), tags: [] });
    await db.cards.add({ ...card('valid', due), fsrs: { due, reps: 2, scheduled_days: 4, last_review: due - 4 * DAY } as never });
    expect(await nextReview(at)).toBe(new Date(2026, 5, 14).getTime());
  });

  it('is undefined when only orphans remain', async () => {
    await db.cards.bulkAdd([card('orphan', NOW - DAY), card('gone', NOW + DAY)]);
    expect(await nextReview(NOW)).toBeUndefined();
  });

  it('is the next local midnight when new cards wait behind the daily cap', async () => {
    await db.mistakes.add({ ...mistake('new'), tags: [] });
    await db.cards.add(card('new', NOW - DAY, 0));
    expect(await nextReview(NOW)).toBe(new Date(NOW).setHours(24, 0, 0, 0));
  });
});

describe('addJudging', () => {
  it('adds the verdict to the newest candidates attempt at that puzzle, after it was saved', async () => {
    const { addJudging } = await import('./play');
    await db.puzzleAttempts.clear();
    await db.puzzleAttempts.bulkAdd([
      { puzzleId: 'p', mode: 'rated', solved: true, timeMs: 1, at: 1, cands: 2 },
      { puzzleId: 'p', mode: 'rated', solved: false, timeMs: 1, at: 2, cands: 3 },
      { puzzleId: 'q', mode: 'rated', solved: true, timeMs: 1, at: 3, cands: 2 },
    ]);
    await addJudging('p', { bestListed: false, missedKinds: ['quiet'] });
    const rows = await db.puzzleAttempts.orderBy('at').toArray();
    expect(rows.map((r) => r.bestListed)).toEqual([undefined, false, undefined]);
    expect(rows[1].missedKinds).toEqual(['quiet']);
  });
});

describe('settleLessonMistake', () => {
  it('a replay the same day is practice; a card missed today is reviewed again once it is due, tomorrow', async () => {
    for (const id of ['g:1', 'g:2']) await db.mistakes.add({ ...mistake(id), tags: [] });
    await syncCards(NOW);
    await settleLessonMistake('g:1', { solved: true, timeMs: 5 }, NOW);
    const first = await db.cards.get('g:1');
    await settleLessonMistake('g:1', { solved: false, timeMs: 5 }, NOW + 60_000);
    expect(await db.cards.get('g:1')).toEqual(first);
    expect(await db.puzzleAttempts.count()).toBe(1);
    await settleLessonMistake('g:2', { solved: false, timeMs: 5 }, NOW);
    await settleLessonMistake('g:2', { solved: true, timeMs: 5 }, (await db.cards.get('g:2'))!.due);
    expect((await db.cards.get('g:2'))!.fsrs.reps).toBe(2);
  });
});
