import { attemptedIds } from '@/lib/srs';
import { getLineLength } from '@/lib/settings';
import { pickPuzzle, type Puzzle } from './data';
import { askAt, EASIEST, getRating } from './rating';

export type Next = { p: Puzzle; rating: number; n: number /* rated attempts so far */ };

// What the hub shows on its board is what its button opens: the puzzle waits here (this tab only) for its mode's page.
const waiting = new Map<string, Puzzle>();
const keyOf = (mode: string, theme = '') => `${mode}:${theme}`;

/** The next puzzle of a Lichess mode: the one the hub is showing, else a new one near your rating from `keys`. */
export async function nextPuzzle(mode: string, keys: string[], theme?: string, seen: Iterable<string> = []): Promise<Next | null> {
  const [{ rating, n }, exclude, len] = await Promise.all([getRating(), attemptedIds(), getLineLength(theme)]);
  for (const id of seen) exclude.add(id);
  const shown = waiting.get(keyOf(mode, theme));
  waiting.delete(keyOf(mode, theme));
  const at = await askAt({ rating, n });
  const p = shown && !exclude.has(shown.id) ? shown : await pickPuzzle(keys, at, exclude, len === 'any' ? 0 : Number(len), undefined, at === EASIEST && len === 'any' ? 1 : undefined);
  return p && { p, rating, n };
}

/** The puzzle `nextPuzzle` will give next, without starting it. */
export async function peekPuzzle(mode: string, keys: string[], theme?: string): Promise<Puzzle | null> {
  const next = await nextPuzzle(mode, keys, theme);
  if (next) waiting.set(keyOf(mode, theme), next.p);
  return next && next.p;
}
