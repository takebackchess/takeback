import { describe, expect, it } from 'vitest';
import type { GameRow } from '@/lib/types';
import { nextGame } from './next';

const g = (id: string, date: number, analysis: GameRow['analysis'] = 'done') => ({ id, date, analysis }) as GameRow;

describe('nextGame', () => {
  it('picks the newest analysed game older than the current one', () => {
    const games = [g('a', 5), g('b', 4, 'pending'), g('c', 3), g('d', 1), g('e', 9)];
    expect(nextGame(games, games[0])?.id).toBe('c');
  });
  it('breaks date ties by id and ends at the oldest', () => {
    const games = [g('x', 2), g('y', 2), g('z', 1)];
    expect(nextGame(games, games[1])?.id).toBe('x');
    expect(nextGame(games, games[0])?.id).toBe('z');
    expect(nextGame(games, games[2])).toBeUndefined();
  });
});
