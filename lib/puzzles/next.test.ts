import { beforeEach, expect, test, vi } from 'vitest';
import type { Puzzle } from './data';

const tried = new Set<string>();
let made = 0;
vi.mock('@/lib/srs', () => ({ attemptedIds: async () => new Set(tried) }));
vi.mock('@/lib/settings', () => ({ getLineLength: async () => 'any' }));
vi.mock('./rating', () => ({ getRating: async () => ({ rating: 1500, n: 0 }), askAt: async () => 1500, EASIEST: 300 }));
vi.mock('./data', () => ({ pickPuzzle: async () => ({ id: `p${++made}` }) as Puzzle }));
const { nextPuzzle, peekPuzzle } = await import('./next');

beforeEach(() => tried.clear());

test('the puzzle shown on the hub is the one its page opens, once', async () => {
  const shown = await peekPuzzle('rated', ['mix']);
  expect((await peekPuzzle('rated', ['mix']))!.id).toBe(shown!.id); // coming back to the hub keeps it
  expect((await nextPuzzle('theme', ['fork'], 'fork'))!.p.id).not.toBe(shown!.id); // another drill's is its own
  expect((await nextPuzzle('rated', ['mix']))!.p.id).toBe(shown!.id);
  expect((await nextPuzzle('rated', ['mix'], undefined, [shown!.id]))!.p.id).not.toBe(shown!.id);
});

test('a shown puzzle solved elsewhere meanwhile is not asked again', async () => {
  const shown = await peekPuzzle('rated', ['mix']);
  tried.add(shown!.id);
  expect((await nextPuzzle('rated', ['mix']))!.p.id).not.toBe(shown!.id);
});
