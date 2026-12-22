import 'fake-indexeddb/auto';
import { liveQuery } from 'dexie';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from './db';
import { FIRST_WEEK, guideProgress, loadGuideProgress, markStep, type WeekId } from './firstWeek';
import { NEW, saveProgress } from '@/lib/masters/lessons';
import { BOT_EVENT } from './names';
import { markSeen } from './review/self';
import { LOOP } from './guide';

const at = (...done: WeekId[]) => guideProgress(new Set(done));
const doneOf = (p: { status: string[] }) => FIRST_WEEK.filter((_, i) => p.status[i] === 'done').map((w) => w.id);

describe('guideProgress', () => {
  it('starts a new player at the first step of the loop', () => {
    expect(at()).toEqual({ status: FIRST_WEEK.map(() => 'open'), next: 0, step: 1 });
  });

  it('moves on as each thing is done, to the loop step of the next one', () => {
    expect(at('games')).toMatchObject({ next: 1, step: 2 });
    expect(at('games', 'review')).toMatchObject({ next: 2, step: 5 });
    expect(at('games', 'review', 'due')).toMatchObject({ next: 3, step: 4 });
  });

  it('keeps the first thing not done as the next one, whatever was done after it', () => {
    expect(at('lesson', 'opening')).toMatchObject({ next: 0, step: 1 });
    expect(at('games', 'due')).toMatchObject({ next: 1, step: 2 });
  });

  it('passes over a skipped step, and counts it as done once it is done', () => {
    expect(guideProgress(new Set(), new Set(['games']))).toMatchObject({ next: 1 });
    expect(guideProgress(new Set(['games']), new Set(['games'])).status[0]).toBe('done');
  });

  it('with nothing open has no next step, and the day starts at "Know what to do today"', () => {
    const all = at(...FIRST_WEEK.map((w) => w.id));
    expect(all).toMatchObject({ next: undefined, step: 3 });
    expect(LOOP[all.step - 1].id).toBe('today');
  });

  it('fills seven days in order, one or two things a day', () => {
    const days = FIRST_WEEK.map((w) => w.day);
    expect([...new Set(days)]).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(days).toEqual([...days].sort((a, b) => a - b));
    expect(Math.max(...days.map((d) => days.filter((x) => x === d).length))).toBeLessThanOrEqual(2);
  });
});

describe('loadGuideProgress', () => {
  beforeEach(() => Promise.all(db.tables.map((t) => t.clear())));

  it('ticks nothing on a device with nothing stored', async () => {
    expect(await loadGuideProgress()).toEqual(at());
  });

  it('ticks a step from what its page stores, and leaves the lesson to the device', async () => {
    await db.games.put({ id: 'g1' } as never);
    await markSeen('g1'); // the review page's own writer: a renamed key fails here
    await db.puzzleAttempts.bulkAdd([{ puzzleId: 'p1', mode: 'targeted' }, { puzzleId: 'm1', mode: 'missed' }] as never[]);
    await db.settings.put({ key: 'repertoire:white:line', value: {} });
    await db.masterGuesses.add({ gameId: 'm' } as never);
    await db.blindfoldRuns.add({ level: 1 } as never);
    expect(doneOf(await loadGuideProgress())).toEqual(['games', 'review', 'due', 'targeted', 'opening', 'masters', 'blindfold']); // no localStorage here: no lesson
  });

  it('wants games brought in: one played here against a bot is not', async () => {
    await db.games.put({ id: 'b1', source: 'pgn', event: BOT_EVENT } as never);
    expect(doneOf(await loadGuideProgress())).toEqual([]);
    await db.games.put({ id: 'g1' } as never);
    expect(doneOf(await loadGuideProgress())).toEqual(['games']);
  });

  it('ticks the master game from a lesson begun', async () => {
    await saveProgress('opera', { ...NEW, at: 1 }); // the lesson's own writer
    expect(doneOf(await loadGuideProgress())).toEqual(['masters']);
  });

  it('does not take a rated puzzle for the due queue or for the puzzles on your patterns', async () => {
    await db.puzzleAttempts.add({ puzzleId: 'p1', mode: 'rated' } as never);
    expect(doneOf(await loadGuideProgress())).toEqual([]);
  });

  it('keeps a page that was opened, and a step that was skipped until it is done', async () => {
    await markStep('thinking', 'seen');
    await markStep('games', 'skipped');
    await markStep('thinking', 'skipped'); // seen stays seen
    const p = await loadGuideProgress();
    expect(doneOf(p)).toEqual(['thinking']);
    expect(p).toMatchObject({ next: 4 }); // no game to look at and nothing due: the lesson is next
    await db.settings.put({ key: 'missed:p1', value: {} });
    expect(await loadGuideProgress()).toMatchObject({ next: 2 }); // a missed puzzle comes back in the queue
    await db.games.put({ id: 'b1', source: 'pgn', event: BOT_EVENT } as never);
    expect(await loadGuideProgress()).toMatchObject({ next: 1 });
    await db.games.put({ id: 'g1' } as never);
    expect(doneOf(await loadGuideProgress())).toEqual(['games', 'thinking']);
  });

  it('is read again when what it reads is written (the list on Today ticks without a reload)', async () => {
    const seen: (number | undefined)[] = [];
    const sub = liveQuery(() => loadGuideProgress()).subscribe((p) => seen.push(p.next));
    await vi.waitFor(() => expect(seen).toEqual([0]));
    await db.games.put({ id: 'g1' } as never);
    await vi.waitFor(() => expect(seen.at(-1)).toBe(1));
    await db.puzzleAttempts.add({ puzzleId: 'm1', mode: 'mistakes' } as never); // out of order: still at the review
    await markSeen('g1');
    await vi.waitFor(() => expect(seen.at(-1)).toBe(3));
    sub.unsubscribe();
  });
});
