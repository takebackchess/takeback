import type { Verdict } from '@/components/comic/LastPanel';
import { whyWrong } from '@/lib/puzzles/why';

/** Judges a try in a position nobody has worked out before: the engine's move is right, and so is one just as good (the
 *  puzzles' rule); any other is answered with the engine's reply, and called losing only when counting the pieces shows why. */
export const judgeWith = (fen: string, best: string) => async (uci: string): Promise<Verdict> => {
  if (uci === best) return { q: 'good', line: [] };
  const { alsoGood, refuteLine } = await import('@/lib/puzzles/refute');
  if (await alsoGood(fen, uci, best)) return { q: 'good', why: 'comic.works.also', line: [] };
  const line = await refuteLine(fen, uci);
  return { q: whyWrong(fen, uci, line) ? 'lost' : 'none', line };
};
