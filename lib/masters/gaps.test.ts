import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { findGap, groupGaps, type Gap } from './gaps';
import { RateLimited, explorerKey } from './explorer';
import type { ExplorerResult } from '@/lib/types';

const fenAfter = (...sans: string[]) => { const c = new Chess(); sans.forEach((s) => c.move(s)); return c.fen(); };
const mv = (san: string, games: number) => ({ uci: san, san, games, white: 0, draws: 0, black: 0 });
// Master theory: 1.e4 e5 2.Nf3 Nc6 3.Bc4 (Bb5 has only 2 games, so it is out).
const BOOK: Record<string, ExplorerResult['moves']> = {
  [explorerKey(fenAfter())]: [mv('e4', 500), mv('d4', 400)],
  [explorerKey(fenAfter('e4'))]: [mv('e5', 300), mv('c5', 200)],
  [explorerKey(fenAfter('e4', 'e5'))]: [mv('Nf3', 250)],
  [explorerKey(fenAfter('e4', 'e5', 'Nf3'))]: [mv('Nc6', 200)],
  [explorerKey(fenAfter('e4', 'e5', 'Nf3', 'Nc6'))]: [mv('Bc4', 90), mv('d4', 40), mv('c3', 10), mv('Nc3', 5), mv('Bb5', 2)],
};
const fake = async (fen: string): Promise<ExplorerResult> => {
  const moves = BOOK[explorerKey(fen)] ?? [];
  return { fen, total: moves.reduce((s, m) => s + m.games, 0), moves, topGames: [] };
};
const RUY = ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6'];

describe('findGap', () => {
  it('finds your first move out of theory', async () => {
    expect(await findGap({ id: 'g', userColor: 'w', result: '0-1', sans: RUY }, fake)).toEqual({
      gameId: 'g', ply: 5, fen: fenAfter('e4', 'e5', 'Nf3', 'Nc6'), played: 'Bb5', masters: ['Bc4', 'd4', 'c3'], yourScore: 0,
    });
  });
  it('opponent leaves book first', async () => {
    expect(await findGap({ id: 'g', userColor: 'w', result: '1-0', sans: ['e4', 'e5', 'Nf3', 'f6'] }, fake)).toBe('opponent');
  });
  it('a short game that never leaves theory has no gap', async () => {
    expect(await findGap({ id: 'g', userColor: 'b', result: '1/2-1/2', sans: ['e4', 'e5'] }, fake)).toBeNull();
  });
  it('a failed lookup rejects and a later full run gives the same gap', async () => {
    let calls = 0;
    const flaky = (fen: string) => (++calls === 3 ? Promise.reject(new RateLimited('slow')) : fake(fen));
    const game = { id: 'g', userColor: 'w' as const, result: '1/2-1/2' as const, sans: RUY };
    await expect(findGap(game, flaky)).rejects.toBeInstanceOf(RateLimited);
    const again = await findGap(game, flaky);
    expect(again).toEqual(await findGap(game, fake));
    expect(again).toMatchObject({ ply: 5, yourScore: 0.5 });
  });
});

describe('groupGaps', () => {
  it('groups by position, counts and averages, most frequent then worst first', () => {
    const g = (gameId: string, fen: string, yourScore: number, played = 'Bb5'): Gap => ({ gameId, ply: 5, fen, played, masters: ['Bc4'], yourScore });
    const groups = groupGaps([g('a', 'X', 1), g('b', 'Y', 1), g('c', 'X', 0, 'd3'), g('d', 'Z', 0), g('e', 'X', 0.5)]);
    expect(groups.map((x) => [x.fen, x.count])).toEqual([['X', 3], ['Z', 1], ['Y', 1]]);
    expect(groups[0]).toMatchObject({ avgScore: 0.5, played: ['Bb5', 'd3'], gameIds: ['a', 'c', 'e'] });
  });
  it('treats transpositions with different move counters as one position', () => {
    const base = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq -';
    const g = (gameId: string, counters: string): Gap => ({ gameId, ply: 5, fen: `${base} ${counters}`, played: 'Bb5', masters: ['Bc4'], yourScore: 1 });
    expect(groupGaps([g('a', '2 3'), g('b', '0 5')]).map((x) => x.count)).toEqual([2]);
  });
});
