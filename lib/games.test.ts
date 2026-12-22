import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { addGames, latestDate } from '@/lib/games';
import type { GameRow } from '@/lib/types';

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
});
