import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { saveSelf, selfReviewed, selfTotals } from './self';
import type { GameRow, MoveRow } from '@/lib/types';

const mv = (gameId: string, ply: number, cls: MoveRow['cls']) => ({ gameId, ply, fen: ply % 2 ? '- w' : '- b', san: 'e4', uci: 'e2e4', cls }) as MoveRow;

beforeEach(async () => {
  await Promise.all([db.games, db.moves, db.settings].map((t) => t.clear()));
});

it('totals every analysed self-reviewed game, skipping games no longer analysed', async () => {
  await db.games.bulkAdd([
    { id: 'a', analysis: 'done', userColor: 'white', date: 0 } as GameRow,
    { id: 'b', analysis: 'done', userColor: 'black', date: 0 } as GameRow,
    { id: 'c', analysis: 'pending', userColor: 'white', date: 0 } as GameRow,
  ]);
  await db.moves.bulkAdd([mv('a', 1, 'blunder'), mv('a', 3, 'good'), mv('a', 5, 'mistake'), mv('b', 2, 'mistake'), mv('c', 1, 'blunder')]);
  await saveSelf('a', [1, 3]); // found 1, false alarm 3, missed 5
  await saveSelf('b', [2]); // found 2
  await saveSelf('c', []);
  expect(await selfTotals()).toEqual({ games: 2, found: 2, missed: 1, wrong: 1 });
  expect(await selfReviewed()).toEqual(new Set(['a', 'b', 'c']));
});

it('holds back only analysed games imported since self-review was switched on, until reviewed', async () => {
  const { setFlag } = await import('@/lib/settings');
  const { heldBack } = await import('./self');
  await db.games.bulkAdd([
    { id: 'old', analysis: 'done', userColor: 'white', date: 0, importedAt: 1 } as GameRow,
    { id: 'new', analysis: 'done', userColor: 'white', date: 0, importedAt: Date.now() + 1000 } as GameRow,
    { id: 'done-self', analysis: 'done', userColor: 'white', date: 0, importedAt: Date.now() + 1000 } as GameRow,
    { id: 'waiting', analysis: 'pending', userColor: 'white', date: 0, importedAt: Date.now() + 1000 } as GameRow,
  ]);
  expect(await heldBack()).toEqual(new Set()); // off
  await setFlag('selfReview', true);
  await saveSelf('done-self', []);
  expect(await heldBack()).toEqual(new Set(['new']));
  await setFlag('selfReview', false);
  expect(await heldBack()).toEqual(new Set());
});

it('saves trimmed notes and ignores a synced row whose notes are malformed', async () => {
  const { loadSelf, NOTE_MAX } = await import('./self');
  await saveSelf('g', [3], { 3: '  feared Nf5  ', 4: '   ', 5: 'x'.repeat(NOTE_MAX + 10) });
  const s = await loadSelf('g');
  expect(s?.notes).toEqual({ 3: 'feared Nf5', 5: 'x'.repeat(NOTE_MAX) });
  await db.settings.put({ key: 'selfreview:h', value: { marked: [], at: 1, notes: { 3: 7 } } });
  expect(await loadSelf('h')).toBeUndefined();
});

it('W1: keeps a draft until the review is compared', async () => {
  const { loadDraft, saveDraft, dropDraft, loadSelf, selfReviewed } = await import('./self');
  await saveDraft('g', [3, 1, 3], { 3: ' thought ' }, 5);
  expect(await loadDraft('g')).toEqual({ marked: [1, 3], at: 5, notes: { 3: 'thought' } });
  expect(await selfReviewed()).toEqual(new Set()); // a draft is not a review
  await saveSelf('g', [1], {}, 6);
  expect(await loadDraft('g')).toBeUndefined();
  expect(await loadSelf('g')).toMatchObject({ marked: [1], at: 6 });
  await saveDraft('h', [], {});
  await dropDraft('h');
  expect(await loadDraft('h')).toBeUndefined();
});

it('W2, W3, W6: offers the newest serious game of the last 21 days not reviewed, analysed or not, nor seen with the engine', async () => {
  const { lastSerious, markSeen } = await import('./self');
  const day = 864e5, now = 100 * day;
  await db.games.bulkAdd([
    { id: 'old', analysis: 'done', speed: 'classical', date: now - 30 * day } as GameRow,
    { id: 'r1', analysis: 'done', speed: 'rapid', date: now - 3 * day } as GameRow,
    { id: 'otb', analysis: 'pending', date: now - 2 * day } as GameRow, // a PGN without a TimeControl, not analysed yet
    { id: 'blitz', analysis: 'done', speed: 'blitz', date: now - day } as GameRow,
    { id: 'broken', analysis: 'error', date: now - day / 2 } as GameRow,
  ]);
  expect((await lastSerious(now)).game?.id).toBe('otb');
  await saveSelf('otb', [], {}, now + 1);
  expect(await lastSerious(now)).toMatchObject({ game: { id: 'r1' }, today: 1 }); // the earlier round comes up next
  await markSeen('r1');
  expect((await lastSerious(now)).game).toBeUndefined(); // 'old' is past 21 days
});

it('keeps a reason only on a marked move, counts the day\'s asks, and reads back the reasons on real mistakes', async () => {
  const { loadSelf, asksLeft, saidReasons, REASON_ASKS } = await import('./self');
  const now = new Date(2026, 10, 13, 12).getTime(), DAY = 864e5;
  await db.mistakes.clear();
  await saveSelf('g', [3, 9], {}, now, { 3: 'reply', 5: 'fast', 9: 'nonsense' as 'reply' });
  expect((await loadSelf('g'))?.reasons).toEqual({ 3: 'reply' });
  expect((await loadSelf('g'))?.marked).toEqual([3, 9]); // a malformed reason drops alone, not the review
  // another game today has REASON_ASKS less the two moves marked in g; g itself still has them all
  expect(await asksLeft('h', now + 1)).toBe(REASON_ASKS - 2);
  expect(await asksLeft('g', now + 1)).toBe(REASON_ASKS);
  expect(await asksLeft('h', now + DAY)).toBe(REASON_ASKS);
  await saveSelf('old', [1], {}, now - 40 * DAY, { 1: 'early' });
  await saveSelf('h', [2, 4], {}, now + 5, { 2: 'idea', 4: 'judged' });
  const m = (id: string) => ({ id, gameId: id.split(':')[0], ply: Number(id.split(':')[1]), fen: '', playedUci: 'e2e4', tags: [], winDrop: 20, phase: 'middlegame', cls: 'mistake' }) as never;
  await db.mistakes.bulkPut([m('g:3'), m('h:4'), m('old:1')]); // h:2 was a false alarm: its reason steers nothing
  expect(await saidReasons(now + 10)).toEqual(['judged', 'reply']); // newest review first, none older than a month
});
