import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { chooseMove, mulberry32 } from '@/lib/bot/levels';
import { tryMove } from '@/lib/puzzles/line';
import { whyWrong } from '@/lib/puzzles/why';
import { EXAMPLE, findMistake, gameOver, graded, OWN_MOVES, readFirst, replay } from './first';

const play = (sans: string) => { const c = new Chess(); return sans.split(' ').map((s) => { const m = c.move(s); return m.from + m.to + (m.promotion ?? ''); }); };

describe('the short game on the first page', () => {
  it('finds the move that lost the queen, and takes any good answer', async () => {
    const own = await findMistake(play('e4 e5 Qh5 Nf6 Qxf7 Kxf7 Nf3 Nc6'), 20000);
    expect(own?.played).toBe('h5f7');
    expect(own!.good).toContain('h5e5');
    expect(own!.good).not.toContain('h5f7');
    expect(whyWrong(own!.fen, own!.played, own!.line)).toEqual({ k: 'takes', piece: 'q' });
  });
  it('finds none in sound moves, in a won game or in no moves', async () => {
    expect(await findMistake(play('e4 e5 Nf3 Nc6 Bc4 Bc5 O-O Nf6'), 20000)).toBeUndefined();
    expect(await findMistake(play('e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#'), 20000)).toBeUndefined();
    expect(await findMistake([])).toBeUndefined();
  });
  it('shows only what the player played, with an answer that is no mistake, and is done in time', async () => {
    for (let seed = 1; seed <= 6; seed++) {
      const rand = mulberry32(seed), moves: string[] = [];
      while (!gameOver(moves)) moves.push(chooseMove(replay(moves)!.fen(), 1, rand)!);
      const from = Date.now(), own = await findMistake(moves);
      expect(Date.now() - from).toBeLessThan(6000);
      if (!own) continue;
      const i = moves.findIndex((m, k) => k % 2 === 0 && m === own.played && replay(moves.slice(0, k))!.fen() === own.fen);
      expect(i).toBeGreaterThanOrEqual(0);
      expect(readFirst({ moves, own })).toEqual({ moves, own });
    }
  }, 60000);
  it('ends after eight moves and their answers, or with the game', () => {
    expect(gameOver(Array(OWN_MOVES * 2).fill('e2e4'))).toBe(true);
    expect(gameOver(play('e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#'))).toBe(true);
    expect(gameOver(play('e4 e5'))).toBe(false);
  });
  it('lets the engine say which moves are good enough (403)', () => {
    const line = (uci: string, cp: number) => ({ uci, score: { cp } }), own = { ...EXAMPLE, good: ['c4b3', 'e1e2'] };
    expect(graded(own, [line('c4b3', 60), line('e4d5', -40), line('e1e2', -41), line('e1g1', -300)])!.good).toEqual(['c4b3', 'e4d5']);
    expect(graded(own, [{ uci: 'e4d5', score: { mate: 2 } }, line('c4b3', 950), line('e1g1', 0)])!.good).toEqual(['e4d5', 'c4b3']); // winning by more is still winning
    expect(graded(own, [line('c4b3', 60), line('e1g1', 0)])).toBeUndefined(); // no mistake after all
    expect(graded(own)).toBe(own);
  });
  it('has an example that is legal and says why', () => {
    for (const m of [EXAMPLE.played, ...EXAMPLE.good]) expect(tryMove(new Chess(EXAMPLE.fen), m)).toBeTruthy();
    expect(whyWrong(EXAMPLE.fen, EXAMPLE.played, EXAMPLE.line)).toEqual({ k: 'takes', piece: 'b' });
  });
  it('drops a stored game or mistake that does not fit', () => {
    expect(readFirst({ moves: ['e2e5'] })).toBeUndefined();
    expect(readFirst('x')).toBeUndefined();
    expect(readFirst({ moves: ['e2e4'], own: { ...EXAMPLE, good: ['a1a8'] } })).toEqual({ moves: ['e2e4'], own: undefined });
  });
});
