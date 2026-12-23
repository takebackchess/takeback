import { beforeEach, expect, it, vi } from 'vitest';
import { alsoGood, refuteLine } from '@/lib/puzzles/refute';
import { judgeWith } from './judge';

vi.mock('@/lib/puzzles/refute', () => ({ alsoGood: vi.fn(), refuteLine: vi.fn() }));
beforeEach(() => { vi.mocked(alsoGood).mockReset(); vi.mocked(refuteLine).mockReset(); });

// Scholar's mate, Black to move: g6 is the engine's move, Qe7 holds too, Nf6 is mated.
const FEN = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3';
const judge = judgeWith(FEN, 'g7g6');

it("the engine's own move is right without asking the engine", async () => {
  expect(await judge('g7g6')).toEqual({ q: 'good', line: [] });
  expect(alsoGood).not.toHaveBeenCalled();
});
it('a move just as good is right too, and says so', async () => {
  vi.mocked(alsoGood).mockResolvedValue(true);
  expect(await judge('d8e7')).toEqual({ q: 'good', why: 'comic.works.also', line: [] });
});
it('any other move is answered; when the engine cannot say, it is never called right', async () => {
  vi.mocked(alsoGood).mockResolvedValue(undefined);
  vi.mocked(refuteLine).mockResolvedValue(['h5f7']);
  expect(await judge('g8f6')).toMatchObject({ q: 'lost', line: ['h5f7'] });
});
