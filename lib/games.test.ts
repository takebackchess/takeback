import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { ACCURACY_V } from '@/lib/analysis/classify';
import { db, STAMP } from '@/lib/db';
import { addGames, getGame, latestDate, listGames } from '@/lib/games';
import type { GameRow, MoveRow } from '@/lib/types';

const g = (id: string, white: string, black: string, userColor: 'white' | 'black', date: number, source: GameRow['source'] = 'lichess'): GameRow =>
  ({ id, source, white, black, userColor, result: '*', date, pgn: '1. e4', importedAt: 0, analysis: 'pending' });

beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); });

describe('games', () => {
  it('addGames twice skips existing', async () => {
    const rows = [g('a', 'Bob', 'Al', 'white', 1), g('b', 'Bob', 'Al', 'white', 2)];
    expect(await addGames(rows)).toEqual({ added: 2, skipped: 0 });
    expect(await addGames(rows)).toEqual({ added: 0, skipped: 2 });
  });
  it('latestDate picks max for that username only, case-insensitive', async () => {
    await addGames([g('a', 'Bob', 'Al', 'white', 5), g('b', 'Zed', 'Bob', 'white', 9), g('c', 'Al', 'BOB', 'black', 7),
      g('d', 'Bob', 'Al', 'white', 99, 'chesscom')]);
    expect(await latestDate('lichess', 'bob')).toBe(7);
    expect(await latestDate('lichess', 'nobody')).toBeUndefined();
  });
  it('counts an accuracy of the old kind again from the moves, and does not make an edit of it', async () => {
    const wins = [50, 15, 40, 5, 3, 2, 2, 2]; // white's, after each move: two blunders by white, then nothing left to lose
    await db.moves.bulkAdd(wins.map((w, i) => ({
      gameId: 'a', ply: i + 1, fen: `8/8/8/8/8/8/8/8 ${i % 2 ? 'w' : 'b'} - - 0 1`, san: 'e4', uci: 'e2e4', bestUci: 'e2e4',
      winBefore: i % 2 ? wins[i - 1] : 100 - (wins[i - 1] ?? 50), winAfter: i % 2 ? w : 100 - w,
    }) as MoveRow));
    await db.games.bulkAdd([
      { ...g('a', 'Bob', 'Al', 'white', 2), analysis: 'done', accuracy: { white: 92, black: 95 } },
      { ...g('b', 'Bob', 'Al', 'white', 1), analysis: 'done', accuracy: { white: 88, black: 90 } }, // no moves to count from
      { ...g('c', 'Bob', 'Al', 'white', 0), analysis: 'done', accuracy: { white: 61, black: 70, v: ACCURACY_V } },
    ]);
    const stamp = () => db.games.get('a').then((r) => (r as unknown as Record<string, unknown>)[STAMP]);
    const before = await stamp();
    const [[a, b, c], again] = await Promise.all([listGames(), getGame('a')]); // two readers at once
    expect(a.accuracy).toMatchObject({ v: ACCURACY_V });
    expect(a.accuracy!.white).toBeLessThan(80);
    expect(again!.accuracy).toEqual(a.accuracy);
    expect([b.accuracy, c.accuracy!.white]).toEqual([undefined, 61]);
    expect((await db.games.get('a'))!.accuracy).toEqual(a.accuracy);
    expect((await db.games.get('b'))!.accuracy!.white).toBe(88); // not lost: its moves may still be on their way
    expect(await stamp()).toBe(before);
  });
});
