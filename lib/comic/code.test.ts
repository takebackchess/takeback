import { expect, it } from 'vitest';
import { decodeComic, encodeComic } from './code';

const c = { fen: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3', uci: 'g8f6', best: 'g7g6', line: ['h5f7'], secs: 2 };

it('goes into an address and back', () => {
  expect(encodeComic(c)).toMatch(/^[\w-]+$/);
  expect(decodeComic(encodeComic(c))).toEqual(c);
  expect(decodeComic(encodeComic({ ...c, line: [], secs: undefined }))).toEqual({ fen: c.fen, uci: c.uci, best: c.best, line: [] });
});
it('refuses what is not a comic', () => {
  for (const bad of ['', 'x'.repeat(40), encodeComic({ ...c, uci: 'g8g5' }), encodeComic({ ...c, best: c.uci }), encodeComic({ ...c, line: ['a1a8'] }), encodeComic({ ...c, fen: '<svg/>' }), 'A'.repeat(401)])
    expect(decodeComic(bad), bad.slice(0, 20)).toBeUndefined();
});
