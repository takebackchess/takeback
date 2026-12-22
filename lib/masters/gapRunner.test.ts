import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Chess } from 'chess.js';
import { db } from '@/lib/db';
import { explorer } from '@/lib/masters/explorer';
import type { GameRow, MoveRow } from '@/lib/types';
import { checkGaps, gapView } from './gapRunner';

const FEN = new Chess().fen();
async function game(id: string, patch: Partial<GameRow> = {}, fen = FEN) {
  await db.games.put({ id, source: 'pgn', date: 1, white: 'me', black: `foe ${id}`, userColor: 'white', result: '1-0', analysis: 'done', ...patch } as GameRow);
  await db.moves.put({ gameId: id, ply: 1, san: 'a3', uci: 'a2a3', fen } as MoveRow);
}
// 1. e4 is the only theory, so 1. a3 is a gap at once
const lookup = vi.spyOn(explorer, 'lookup').mockImplementation(async (fen) => ({ fen, total: 100, topGames: [], moves: [{ uci: 'e2e4', san: 'e4', games: 100, white: 0, draws: 0, black: 0 }] }));

beforeEach(async () => {
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('window', new EventTarget());
  await Promise.all([db.games.clear(), db.moves.clear(), db.gaps.clear()]);
  lookup.mockClear();
});

describe('checkGaps', () => {
  it('looks up only the games it has not checked, and keeps the rest', async () => {
    await game('a');
    await game('b', { analysis: 'pending' });
    await game('c', {}, '4k3/8/8/8/8/8/P7/4K3 w - - 0 1'); // set up: no theory to leave
    await checkGaps();
    expect(gapView()).toMatchObject({ phase: 'done', total: 1, rows: [{ gameId: 'a', gap: { ply: 1, played: 'a3', masters: ['e4'], yourScore: 1 } }] });
    expect(lookup).toHaveBeenCalledTimes(1);

    await checkGaps(); // the next visit
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(gapView().rows).toHaveLength(1);

    await db.games.update('b', { analysis: 'done' });
    await checkGaps();
    expect(lookup).toHaveBeenCalledTimes(2); // b alone
    expect(gapView()).toMatchObject({ phase: 'done', total: 2 });

    await db.games.update('a', { userColor: 'black' }); // your side was corrected: that game is read again
    await checkGaps();
    expect(lookup).toHaveBeenCalledTimes(3);
    expect(gapView().rows.find((r) => r.gameId === 'a')?.gap).toBe('opponent');
  });

  it('does no work offline and shows what it has', async () => {
    await game('a');
    await checkGaps();
    await game('b');
    lookup.mockClear();
    vi.stubGlobal('navigator', { onLine: false });
    await checkGaps();
    expect(lookup).not.toHaveBeenCalled();
    expect(gapView()).toMatchObject({ phase: 'offline', total: 2, rows: [{ gameId: 'a' }] });
  });

  it('keeps nothing for a game whose lookup failed', async () => {
    await game('a');
    lookup.mockRejectedValueOnce(new Error('503'));
    await checkGaps();
    expect(gapView().phase).toBe('error');
    await checkGaps();
    expect(gapView()).toMatchObject({ phase: 'done', rows: [{ gameId: 'a' }] });
  });

  it('a game deleted while the check runs gets no row, and is checked after a new import', async () => {
    await game('a');
    await game('b');
    await game('c');
    // during the first lookup: that game goes, and one still waiting
    lookup.mockImplementationOnce(async (fen) => {
      await Promise.all(['a', 'b'].map((id) => Promise.all([db.games.delete(id), db.moves.where('gameId').equals(id).delete()])));
      return { fen, total: 0, topGames: [], moves: [] };
    });
    await checkGaps();
    expect((await db.gaps.toArray()).map((r) => r.gameId)).toEqual(['c']);
    expect(gapView()).toMatchObject({ phase: 'done', total: 1, rows: [{ gameId: 'c' }] });
    await game('b');
    await checkGaps();
    expect(gapView().rows.map((r) => r.gameId).sort()).toEqual(['b', 'c']);
  });
});
