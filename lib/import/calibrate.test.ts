import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { getLevel, setLevel } from '@/lib/settings';
import { askAt, getRating, saveRating } from '@/lib/puzzles/rating';
import type { GameRow } from '@/lib/types';
import { calibrate, levelFor, mayCalibrate } from './calibrate';

const game = (id: string, date: number, rating?: number, source: GameRow['source'] = 'lichess'): GameRow => ({
  id, source, white: 'a', black: 'b', userColor: 'white', result: '*', date, pgn: '', importedAt: 0, analysis: 'pending',
  ...(rating !== undefined && { rating }),
});

beforeEach(async () => { await Promise.all([db.games.clear(), db.settings.clear(), db.puzzleAttempts.clear()]); });

it('maps a rating to a level, with lower cuts for Chess.com', () => {
  expect([levelFor(1199), levelFor(1200), levelFor(1799), levelFor(1800)]).toEqual(['new', 'club', 'club', 'strong']);
  expect([levelFor(999, 'chesscom'), levelFor(1000, 'chesscom'), levelFor(1599, 'chesscom'), levelFor(1600, 'chesscom')]).toEqual(['new', 'club', 'club', 'strong']);
  expect(levelFor(1700, 'pgn')).toBe('club'); // PGN Elo on the Lichess/FIDE-like cuts
});

it('sets the level and the unplayed puzzle rating from the median of the newest rated games, once', async () => {
  expect(await mayCalibrate()).toBe(true);
  // 21 rated games: the oldest (900) falls out; the median of the newest 20 is 2050
  await db.games.bulkAdd([game('old', 0, 900), ...Array.from({ length: 20 }, (_, i) => game(`g${i}`, i + 1, i < 10 ? 2000 : 2100)), game('none', 30)]);
  expect(await calibrate(true)).toEqual({ level: 'strong', rating: 2050 });
  expect(await getLevel()).toBe('strong');
  expect(await getRating()).toEqual({ rating: 2050, n: 0 });
  await db.settings.delete('level');
  await db.games.clear();
  expect(await mayCalibrate()).toBe(false); // the flag: never a second time, even with the level unset again
});

it('an import without ratings sets nothing and leaves the next one its chance', async () => {
  await db.games.add(game('otb', 1, undefined, 'pgn'));
  expect(await calibrate(await mayCalibrate())).toBeUndefined();
  expect(await db.settings.get('calibrated')).toBeUndefined();
  expect(await mayCalibrate()).toBe(true);
  await db.settings.put({ key: 'calibrated', value: true }); // older versions wrote this even with nothing to set from
  expect(await mayCalibrate()).toBe(true);
});

it('a Chess.com 1650 is strong; a Lichess 1650 is club', async () => {
  await db.games.add(game('c', 1, 1650, 'chesscom'));
  expect(await calibrate(true)).toEqual({ level: 'strong', rating: 1650 });
  await db.settings.clear();
  await db.games.clear();
  await db.games.add(game('l', 1, 1650));
  expect(await calibrate(true)).toEqual({ level: 'club', rating: 1650 });
});

it('never switches a long-time user whose site games predate stored ratings', async () => {
  await db.settings.put({ key: 'calibrated', value: true }); // the old flag, written with nothing to set from
  await db.games.bulkAdd([game('october', 1), game('cc', 2, undefined, 'chesscom')]); // no rating: imported before ratings were kept
  expect(await mayCalibrate()).toBe(false);
  await db.games.clear();
  await db.games.add(game('otb', 1, undefined, 'pgn')); // a PGN without Elo still leaves the next import its chance
  expect(await mayCalibrate()).toBe(true);
  await db.games.add(game('otb2', 2, 2100, 'pgn'));
  expect(await mayCalibrate()).toBe(false); // a PGN Elo is already stored: not the first with ratings
});

it('leaves alone a user with rated games, a chosen level and a settled puzzle rating', async () => {
  await db.games.add(game('a', 1, 2400));
  expect(await mayCalibrate()).toBe(false); // rated games stored before: a long-time user on the default
  await db.games.clear();
  await setLevel('new');
  expect(await mayCalibrate()).toBe(false);
  await db.settings.clear();
  await db.games.add(game('a', 1, 2400));
  await saveRating({ rating: 1720, n: 20 });
  expect(await calibrate(true)).toEqual({ level: 'strong', rating: 2400 });
  expect(await getRating()).toEqual({ rating: 1720, n: 20 });
});

it('lifts a puzzle rating that began at a guess, and takes nothing earned (362)', async () => {
  for (const [games, had, now] of [[1900, 286, 1900], [1500, 286, 1500], [700, 286, 700], [700, 820, 820]]) {
    await Promise.all([db.games.clear(), db.settings.clear()]);
    await setLevel('new', true); // "Everything else" on the first page
    await saveRating({ rating: had, n: 1 });
    const may = await mayCalibrate();
    await db.games.add(game('a', 1, games));
    await calibrate(may);
    expect(await getRating()).toEqual({ rating: now, n: 1 });
    expect(await askAt(await getRating())).toBe(now);
  }
});
