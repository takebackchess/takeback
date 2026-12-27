import { expect, it } from 'vitest';
import { parsePgnTree, PgnMoveError, type PgnMove } from './tree';

// every line from the root as SAN, in tree order
const lines = (kids: PgnMove[], path: string[] = []): string[] =>
  kids.flatMap((k) => (k.kids.length ? lines(k.kids, [...path, k.san]) : [[...path, k.san].join(' ')]));

it('reads variations, nested ones included, as branches of one tree', () => {
  const t = parsePgnTree(`[Event "Invented prep"]
[White "Me"]

1. d4 d5 (1... Nf6 2. c4 e6 (2... g6 3. Nc3) 3. Nf3) 2. c4 e6 3. Nc3 *`);
  expect(t.headers.Event).toBe('Invented prep');
  expect(lines(t.kids)).toEqual(['d4 d5 c4 e6 Nc3', 'd4 Nf6 c4 e6 Nf3', 'd4 Nf6 c4 g6 Nc3']);
  expect(t.kids[0].kids.map((k) => k.san)).toEqual(['d5', 'Nf6']);
  expect(t.kids[0].kids[1].uci).toBe('g8f6');
});

it('keeps comments with their moves, drops [%…] commands, and gives a leading comment to the next move', () => {
  const t = parsePgnTree('{Start here} 1. e4 {[%clk 0:05:00] The main move} e5 ( {Also fine} 1... c5 {Sharp} ) 2. Nf3 *');
  const [e4] = t.kids;
  expect(e4.comment).toBe('Start here The main move');
  expect(e4.kids.map((k) => [k.san, k.comment])).toEqual([['e5', undefined], ['c5', 'Also fine Sharp']]);
});

it('skips move numbers, ; comments, evaluation signs and results, and reads 0-0', () => {
  const t = parsePgnTree('1.e4!? $1 e5 (1...c5?!) ; a line comment (1...d5)\n2.Nf3 Nc6 3.Bc4 Bc5 4.0-0 ± 1-0');
  expect(lines(t.kids)).toEqual(['e4 e5 Nf3 Nc6 Bc4 Bc5 O-O', 'e4 c5']);
});

it('keeps each move\'s marks, glyphs as their NAG, and comments inside variations', () => {
  const t = parsePgnTree('1.e4!? $1 e5 (1...c5?! {Sharp} 2.Nf3 ! (2.c3 ??) $14) (1...d5 $2 2.exd5!!) 2.Nf3? *');
  const [e4] = t.kids;
  const [e5, c5, d5] = e4.kids;
  expect(e4.nags).toEqual([5, 1]);
  expect(e5.nags).toBeUndefined();
  expect([c5.nags, c5.comment]).toEqual([[6], 'Sharp']);
  expect(c5.kids.map((k) => [k.san, k.nags])).toEqual([['Nf3', [1, 14]], ['c3', [4]]]);
  expect([d5.nags, d5.kids[0].nags]).toEqual([[2], [3]]);
  expect(e5.kids[0].nags).toEqual([2]);
});

it('starts from a [FEN] tag', () => {
  const fen = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';
  const t = parsePgnTree(`[FEN "${fen}"]\n[SetUp "1"]\n\n1. e4 Kd7 *`);
  expect(t.fen).toBe(fen);
  expect(t.kids[0].fen).toBe(fen);
});

it('merges a move written twice into one node', () => {
  const t = parsePgnTree('1. e4 (1. e4 c5) e5 *');
  expect(lines(t.kids)).toEqual(['e4 c5', 'e4 e5']); // c5 was read first
});

it('names the first move it cannot play, and rejects unbalanced variations', () => {
  expect(() => parsePgnTree('1. e4 e5 2. Ke3 *')).toThrow(PgnMoveError);
  try { parsePgnTree('1. e4 e5 2. Ke3 *'); } catch (e) { expect((e as PgnMoveError).san).toBe('Ke3'); }
  expect(() => parsePgnTree('1. e4 (1. d4')).toThrow(PgnMoveError);
  expect(() => parsePgnTree('1. e4 e5)')).toThrow(PgnMoveError);
  expect(() => parsePgnTree('(1. e4)')).toThrow(PgnMoveError);
});

it('reads moves with the signs people add, and leaves the comments alone', () => {
  const t = parsePgnTree('1. e4 a6 2. e5 d5 3. exd6 (e.p.) {e.p. ♘ ±} (3. ♘f3± e6 ±) 3... Qxd6++ *');
  expect(lines(t.kids)).toEqual(['e4 a6 e5 d5 exd6 Qxd6', 'e4 a6 e5 d5 Nf3 e6']);
  expect(t.kids[0].kids[0].kids[0].kids[0].kids[0].comment).toBe('e.p. ♘ ±');
});
