import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { expect, it } from 'vitest';

it('version 2 resets done games to pending and adds the insight tables', async () => {
  const v1 = new Dexie('blindspot');
  v1.version(1).stores({ games: 'id, source, date, analysis', moves: '[gameId+ply], gameId', evals: 'fen', settings: 'key' });
  await v1.table('games').bulkAdd([
    { id: 'd', source: 'pgn', white: 'a', black: 'b', userColor: 'white', result: '*', date: 1, pgn: '1. e4', importedAt: 0, analysis: 'done' },
    { id: 'e', source: 'pgn', white: 'a', black: 'b', userColor: 'white', result: '*', date: 2, pgn: '1. e4', importedAt: 0, analysis: 'error' },
  ]);
  v1.close();

  const { db } = await import('@/lib/db'); // opened only after the v1 database exists
  await db.open();
  expect(db.verno).toBe(9);
  expect((await db.games.get('d'))!.analysis).toBe('pending');
  expect((await db.games.get('e'))!.analysis).toBe('error');
  expect(await db.opportunities.count()).toBe(0);
  expect(await db.mistakes.count()).toBe(0);
  expect(await db.snapshots.count()).toBe(0);
});

it('version 2 databases open as version 3 with mistakes intact', async () => {
  const { default: Dexie } = await import('dexie');
  await Dexie.delete('blindspot');
  const v2 = new Dexie('blindspot');
  v2.version(1).stores({ games: 'id, source, date, analysis', moves: '[gameId+ply], gameId', evals: 'fen', settings: 'key' });
  v2.version(2).stores({ mistakes: 'id, gameId', opportunities: '[gameId+ply], gameId, date', snapshots: 'weekStart' });
  await v2.table('mistakes').add({ id: 'g:1', gameId: 'g' });
  v2.close();
  const { db } = await import('@/lib/db');
  db.close();
  await db.open();
  expect(db.verno).toBe(9);
  expect(await db.mistakes.count()).toBe(1);
  expect(await db.cards.count()).toBe(0);
  expect(await db.puzzleAttempts.count()).toBe(0);
});

it('version 3 databases open as version 5 with cards intact', async () => {
  const { default: Dexie } = await import('dexie');
  await Dexie.delete('blindspot');
  const v3 = new Dexie('blindspot');
  v3.version(1).stores({ games: 'id, source, date, analysis', moves: '[gameId+ply], gameId', evals: 'fen', settings: 'key' });
  v3.version(2).stores({ mistakes: 'id, gameId', opportunities: '[gameId+ply], gameId, date', snapshots: 'weekStart' });
  v3.version(3).stores({ cards: 'id, due', puzzleAttempts: '++id, puzzleId, at' });
  await v3.table('cards').add({ id: 'c1', due: 1 });
  v3.close();
  const { db } = await import('@/lib/db');
  db.close();
  await db.open();
  expect(db.verno).toBe(9);
  expect(await db.cards.count()).toBe(1);
  expect(await db.memoryRuns.count()).toBe(0);
});

it('version 4 databases open as version 5 with memoryRuns intact', async () => {
  await Dexie.delete('blindspot');
  const v4 = new Dexie('blindspot');
  v4.version(1).stores({ games: 'id, source, date, analysis', moves: '[gameId+ply], gameId', evals: 'fen', settings: 'key' });
  v4.version(2).stores({ mistakes: 'id, gameId', opportunities: '[gameId+ply], gameId, date', snapshots: 'weekStart' });
  v4.version(3).stores({ cards: 'id, due', puzzleAttempts: '++id, puzzleId, at' });
  v4.version(4).stores({ memoryRuns: '++id, [source+pieces+seconds], [source+pieces], at' });
  await v4.table('memoryRuns').add({ pieces: 5, seconds: 10, source: 'real', accuracy: 1, at: 1 });
  v4.close();
  const { db } = await import('@/lib/db');
  db.close();
  await db.open();
  expect(db.verno).toBe(9);
  expect(await db.memoryRuns.count()).toBe(1);
  expect(await db.blindfoldRuns.count()).toBe(0);
});

it('version 5 databases open as version 6 with blindfoldRuns intact', async () => {
  await Dexie.delete('blindspot');
  const v5 = new Dexie('blindspot');
  v5.version(1).stores({ games: 'id, source, date, analysis', moves: '[gameId+ply], gameId', evals: 'fen', settings: 'key' });
  v5.version(2).stores({ mistakes: 'id, gameId', opportunities: '[gameId+ply], gameId, date', snapshots: 'weekStart' });
  v5.version(3).stores({ cards: 'id, due', puzzleAttempts: '++id, puzzleId, at' });
  v5.version(4).stores({ memoryRuns: '++id, [source+pieces+seconds], [source+pieces], at' });
  v5.version(5).stores({ blindfoldRuns: '++id, level, at' });
  await v5.table('blindfoldRuns').add({ level: 1, result: 'pass', peeks: 0, at: 1 });
  v5.close();
  const { db } = await import('@/lib/db');
  db.close();
  await db.open();
  expect(db.verno).toBe(9);
  expect(await db.blindfoldRuns.count()).toBe(1);
  expect(await db.puzzleRuns.count()).toBe(0);
});

it('version 6 databases open as version 9 with puzzleRuns intact', async () => {
  await Dexie.delete('blindspot');
  const v6 = new Dexie('blindspot');
  v6.version(1).stores({ games: 'id, source, date, analysis', moves: '[gameId+ply], gameId', evals: 'fen', settings: 'key' });
  v6.version(2).stores({ mistakes: 'id, gameId', opportunities: '[gameId+ply], gameId, date', snapshots: 'weekStart' });
  v6.version(3).stores({ cards: 'id, due', puzzleAttempts: '++id, puzzleId, at' });
  v6.version(4).stores({ memoryRuns: '++id, [source+pieces+seconds], [source+pieces], at' });
  v6.version(5).stores({ blindfoldRuns: '++id, level, at' });
  v6.version(6).stores({ puzzleRuns: '++id, mode, at' });
  await v6.table('puzzleRuns').add({ mode: 'streak', score: 3, misses: 0, combo: 0, solves: [], at: 1, durationMs: 1 });
  v6.close();
  const { db } = await import('@/lib/db');
  db.close();
  await db.open();
  expect(db.verno).toBe(9);
  expect(await db.puzzleRuns.count()).toBe(1);
  expect(await db.explorer.count()).toBe(0);
  expect(await db.masterGuesses.count()).toBe(0);
  expect(await db.lines.count()).toBe(0);
});

it('a mistake stored without labels is read as one with none; a whole one is read as it is', async () => {
  const { db } = await import('@/lib/db');
  await db.mistakes.clear();
  await db.mistakes.bulkPut([{ id: 'g:1', gameId: 'g', ply: 1 }, { id: 'g:3', gameId: 'g', ply: 3, tags: ['missed_fork'] }] as never);
  expect((await db.mistakes.toArray()).map((m) => m.tags)).toEqual([[], ['missed_fork']]);
  expect((await db.mistakes.where('gameId').equals('g').sortBy('ply')).map((m) => m.tags)).toEqual([[], ['missed_fork']]);
  expect((await db.mistakes.get('g:1'))?.tags).toEqual([]);
  expect(await db.mistakes.get('gone')).toBeUndefined();
  expect((await db.mistakes.bulkGet(['g:1', 'gone'])).map((m) => m?.tags)).toEqual([[], undefined]);
  await db.mistakes.bulkPut(await db.mistakes.toArray()); // read, then written back
  expect(await db.mistakes.count()).toBe(2);
  await db.mistakes.clear();
});
