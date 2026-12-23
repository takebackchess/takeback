import { describe, expect, it } from 'vitest';
import type { AttemptRow, GameRow, MistakeRow } from '@/lib/types';
import { tiles } from './load';

const game = (id: string, date: number, o: Partial<GameRow> = {}): GameRow => ({ id, source: 'pgn', white: 'a', black: 'b', userColor: 'white', result: '0-1', date, pgn: '', importedAt: 1, analysis: 'done', ...o });
const slip = (gameId: string, ply: number, winDrop: number, o: Partial<MistakeRow> = {}): MistakeRow => ({ id: `${gameId}:${ply}`, gameId, ply, fen: '', playedUci: 'a2a3', bestUci: 'e2e4', tags: [], winDrop, phase: 'opening', cls: 'mistake', ...o } as MistakeRow);
const tried = (puzzleId: string, solved: boolean, at: number, mode: AttemptRow['mode'] = 'mistakes'): AttemptRow => ({ puzzleId, mode, solved, timeMs: 1, at });

describe('tiles', () => {
  it('shows each game once, at the move that cost most, newest game first', () => {
    const list = tiles([game('old', 1), game('new', 2), game('clean', 3)], [slip('old', 5, 20), slip('old', 9, 40), slip('new', 7, 15)], []);
    expect(list.map((t) => t.m.id)).toEqual(['new:7', 'old:9']);
  });
  it('leaves out moves without an answer, games still being read and games you are to review first', () => {
    const list = tiles([game('a', 1), game('b', 2, { analysis: 'pending' }), game('c', 3)], [slip('a', 5, 50, { bestUci: undefined }), slip('a', 7, 12), slip('b', 5, 20), slip('c', 5, 20)], [], new Set(['c']));
    expect(list.map((t) => t.m.id)).toEqual(['a:7']);
  });
  it('carries the last try, whatever order the tries come in', () => {
    const list = tiles([game('a', 1), game('b', 2)], [slip('a', 5, 20), slip('b', 5, 20)], [tried('a:5', true, 9), tried('a:5', false, 3), tried('b:5', true, 4, 'critical')]);
    expect(list.map((t) => t.found)).toEqual([undefined, true]);
  });
});
