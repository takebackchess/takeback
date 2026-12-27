import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { Chess } from 'chess.js';
import { db } from '@/lib/db';
import { addLine, bookLines, bookSize, BookTooBig, compactPgn, deleteBook, learnNow, loadBooks, loadRepertoire, MAX_BOOK_CHARS, MAX_BOOKS_CHARS, MAX_RAW_CHARS, movesText, numberedPath, posKey, repertoirePgn, replaceBook, saveBook, setBookDepth, type RepLine } from './repertoire';
import { prepEnds } from './gaps';
import { parsePgnTree, PgnMoveError } from '@/lib/pgn/tree';

// counts the parses: a load after the first must not parse again
vi.mock('@/lib/pgn/tree', async (real) => {
  const m = await real<typeof import('@/lib/pgn/tree')>();
  return { ...m, parsePgnTree: vi.fn(m.parsePgnTree) };
});

// an invented repertoire for Black against 1. d4 and 1. c4, one sideline for White at move 2
const PREP = `[Event "Black: invented"]

1. d4 Nf6 2. c4 (2. Nf3 d5 {Calm}) 2... e6 {The main idea} 3. Nc3 Bb4 (3... d5 4. cxd5) 4. e3 O-O *

[Event "Black: invented 2"]

1. c4 e5 2. Nc3 Nf6 *`;

const fenAfter = (sans: string[]) => { const c = new Chess(); for (const s of sans) c.move(s); return c.fen(); };

beforeEach(async () => { await db.delete(); await db.open(); });

it('makes a line of each of your moves, as deep as the PGN, with the reply before it and the comment', () => {
  const { lines, branches } = bookLines({ id: 'b1', color: 'black', pgn: PREP });
  expect(lines.map((l) => [...l.path, l.san].join(' '))).toEqual([
    // W21: shallowest first, then in the PGN's order
    'd4 Nf6', 'c4 e5', 'd4 Nf6 c4 e6', 'd4 Nf6 Nf3 d5', 'c4 e5 Nc3 Nf6', 'd4 Nf6 c4 e6 Nc3 Bb4', 'd4 Nf6 c4 e6 Nc3 Bb4 e3 O-O',
  ]);
  // 3... d5 is a second move of yours in the position after 3. Nc3: accepted, not a line of its own
  const bb4 = lines[5];
  expect(bb4).toMatchObject({ answer: 'f8b4', alts: ['d7d5'], book: 'b1', color: 'black', reply: 'b1c3', before: fenAfter(['d4', 'Nf6', 'c4', 'e6']) });
  expect(lines[2].comment).toBe('The main idea');
  expect(lines[3].comment).toBe('Calm');
  expect(branches).toBe(4); // ...O-O, ...d5 (2. Nf3), 4. cxd5, ...Nf6 (1. c4)
});

it("takes a game's colour from its [Orientation] tag", () => {
  const { lines } = bookLines({ id: 'b', color: 'black', pgn: '[Event "x"]\n[Orientation "white"]\n\n1. e4 e5 2. Nf3 *' });
  expect(lines.map((l) => [l.color, l.san])).toEqual([['white', 'e4'], ['white', 'Nf3']]);
});

it('saves, lists and deletes a repertoire; a bad PGN or one with none of your moves is refused', async () => {
  await expect(saveBook({ name: 'x', color: 'white', pgn: '1. e4 e5 2. Ke3' })).rejects.toBeInstanceOf(PgnMoveError);
  await expect(saveBook({ name: 'x', color: 'white', pgn: '' })).rejects.toThrow('empty');
  const id = await saveBook({ name: 'Black vs 1.d4', color: 'black', pgn: PREP }, 1000);
  expect(await loadBooks()).toMatchObject([{ id, name: 'Black vs 1.d4', color: 'black', at: 1000 }]);
  await deleteBook(id);
  expect(await loadBooks()).toEqual([]);
});

it('a move of any of your files is an answer, whichever file was added first', async () => {
  const ids = [await saveBook({ name: 'Knight', color: 'white', pgn: '1. e4 e5 2. Nf3 *' }, 1000), await saveBook({ name: 'Gambit', color: 'white', pgn: '1. e4 e5 2. f4 (2. Bc4) *' }, 1001)];
  const { lines } = await loadRepertoire(2000);
  const at = lines.filter((l) => posKey(l.fen) === posKey(fenAfter(['e4', 'e5'])));
  expect(at).toMatchObject([{ answer: 'g1f3', alts: ['f2f4', 'f1c4'] }]);
  expect(lines.find((l) => l.san === 'e4')?.alts).toBeUndefined();
  for (const id of ids) await deleteBook(id);
});

it('an imported move is the answer where it covers a position; inferred lines stay elsewhere', async () => {
  // four analysed games as Black: 1. d4 d5 twice (inferred), and 1. e4 e5 twice
  const rows = (gameId: string, sans: string[]) => {
    const c = new Chess();
    return sans.map((san, i) => { const fen = c.fen(); const m = c.move(san); return { gameId, ply: i + 1, fen, san: m.san, uci: m.from + m.to, winBefore: 50, winAfter: 50, bestUci: m.from + m.to }; });
  };
  await db.games.bulkPut(['a', 'b', 'c', 'd'].map((id, i) => ({ id, source: 'pgn', white: 'w', black: 'me', userColor: 'black', result: '*', date: i, pgn: '', importedAt: 0, analysis: 'done' }) as never));
  await db.moves.bulkPut([...rows('a', ['d4', 'd5']), ...rows('b', ['d4', 'd5']), ...rows('c', ['e4', 'e5']), ...rows('d', ['e4', 'e5'])]);
  await saveBook({ name: 'Black vs 1.d4', color: 'black', pgn: PREP }, 1000);
  const { lines, books, due } = await loadRepertoire(2000);
  const at = (sans: string[]) => lines.filter((l) => posKey(l.fen) === posKey(fenAfter(sans))).map((l) => [l.san, !!l.book]);
  expect(at(['d4'])).toEqual([['Nf6', true]]); // not the inferred d5
  expect(at(['e4'])).toEqual([['e5', false]]);
  expect(books).toMatchObject([{ name: 'Black vs 1.d4', moves: 7, branches: 4 }]);
  expect(due[0].book).toBeDefined(); // imported lines come first, in the PGN's order
  // play-outs start where the imported prep ends
  const ends = prepEnds(lines).map((e) => e.path.join(' '));
  expect(ends).toEqual(expect.arrayContaining(['d4 Nf6 c4 e6 Nc3 Bb4 e3 O-O', 'd4 Nf6 Nf3 d5', 'c4 e5 Nc3 Nf6', 'e4 e5']));
  expect(ends).not.toContain('d4 Nf6');
  expect(ends.at(-1)).toBe('e4 e5'); // imported ends first: games behind them don't rank them
});

it('parses a book once: at import, or on the first load after a sync brings it in', async () => {
  const parses = vi.mocked(parsePgnTree);
  await saveBook({ name: 'Black vs 1.d4', color: 'black', pgn: PREP }, 1000);
  // a book written by sync, never imported on this device
  await db.settings.put({ key: 'repbook:synced', value: { name: 'From the laptop', color: 'white', pgn: '1. e4 e5 2. Nf3 *', at: 5 } });
  parses.mockClear();
  const first = await loadRepertoire(2000);
  expect(parses).toHaveBeenCalledTimes(1); // the synced one only
  parses.mockClear();
  const again = await loadRepertoire(3000);
  expect(parses).not.toHaveBeenCalled();
  expect(again.lines.map((l) => l.id)).toEqual(first.lines.map((l) => l.id));
  expect(again.lines.find((l) => l.san === 'Nf3' && l.color === 'white')?.bookName).toBe('From the laptop');
});

it('refuses one book past MAX_BOOK_CHARS, and an import that takes all books past MAX_BOOKS_CHARS', async () => {
  // n characters as stored: compactPgn keeps this as it is
  const padded = (n: number) => { const head = '[Event "?"]\n\n1. e4 {'; return `${head}${'x'.repeat(n - head.length - 4)}} *\n`; };
  expect(compactPgn(padded(100), 'white')).toBe(padded(100));
  await expect(saveBook({ name: 'big', color: 'white', pgn: padded(MAX_BOOK_CHARS + 1) })).rejects.toThrow('size');
  const per = MAX_BOOK_CHARS;
  for (let i = 0; i < Math.floor(MAX_BOOKS_CHARS / per); i++) await saveBook({ name: `b${i}`, color: 'white', pgn: padded(per) }, 100 + i);
  await expect(saveBook({ name: 'one more', color: 'white', pgn: '1. d4 *' })).rejects.toThrow('total');
  expect(await loadBooks()).toHaveLength(Math.floor(MAX_BOOKS_CHARS / per));
});

it('stores an annotated file compacted: the lines and the notes on your moves stay, the rest goes before the cap is measured', async () => {
  const long = (s: string) => s.repeat(MAX_BOOK_CHARS / s.length / 2);
  // an invented correspondence-style file for Black: long notes on White's moves, NAGs, clock and eval commands, extra tags
  const raw = `[Event "Black: annotated"]
[Site "?"]
[White "Opponent D"]
[Annotator "Opponent E"]

1. d4 {${long('White builds the centre. ')}} Nf6 $1 {[%eval 0.2] Flexible} 2. c4 !? {${long('A second note on White. ')}} (2. Nf3 $5 d5 {[%clk 0:10:00]}) 2... e6 3. Nc3 Bb4 *

[Event "Black: two"]
[Orientation "white"]

1. e4 {Mine here: White's file} e5 {not mine} *`;
  expect(raw.length).toBeGreaterThan(MAX_BOOK_CHARS);
  const pgn = compactPgn(raw, 'black');
  expect(pgn).toBe(`[Event "Black: annotated"]

1. d4 Nf6! {Flexible} 2. c4!? (2. Nf3!? d5) 2... e6 3. Nc3 Bb4 *

[Event "Black: two"]
[Orientation "white"]

1. e4 {Mine here: White's file} 1... e5 *
`);
  // the same lines and notes as the file as given
  const strip = (r: ReturnType<typeof bookLines>) => r.lines.map((l) => [l.id, l.answer, l.comment, l.reply, l.alts]);
  expect(strip(bookLines({ id: 'x', color: 'black', pgn }))).toEqual(strip(bookLines({ id: 'x', color: 'black', pgn: raw })));
  const id = await saveBook({ name: 'Annotated', color: 'black', pgn: raw }, 1000);
  expect((await loadBooks()).find((b) => b.id === id)?.pgn).toBe(pgn);
  // a quoted tag and a variation on the first move round-trip
  const tricky = '[Event "The \\"main\\" one"]\n\n1. d4 (1. c4 {English} e5) 1... d5 *';
  expect(compactPgn(compactPgn(tricky, 'white'), 'white')).toBe(compactPgn(tricky, 'white'));
  expect(compactPgn(tricky, 'white')).toBe('[Event "The \\"main\\" one"]\n\n1. d4 (1. c4 {English} 1... e5) 1... d5 *\n');
  expect(bookLines({ id: 't', color: 'white', pgn: compactPgn(tricky, 'white') }).lines.map((l) => [l.san, l.alts])).toEqual([['d4', ['c2c4']]]);
});

it('still too big compacted: refused with its size; past the raw cap: not read at all', async () => {
  const notes = `[Event "Mine"]\n\n1. e4 {${'Your own long note. '.repeat(MAX_BOOK_CHARS / 20)}} *`;
  const err = await saveBook({ name: 'big', color: 'white', pgn: notes }).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(BookTooBig);
  expect((err as BookTooBig).size).toBeGreaterThan(MAX_BOOK_CHARS);
  await expect(saveBook({ name: 'huge', color: 'white', pgn: 'x'.repeat(MAX_RAW_CHARS + 1) })).rejects.toThrow('raw');
  expect(await loadBooks()).toEqual([]);
});

it('more moves than the cap holds: refused before any parse, with the size of its moves', async () => {
  const parses = vi.mocked(parsePgnTree);
  const moves = `[Event "Many"]\n[Annotator "?"]\n\n${'1. d4 $1 {a note} d5 2. c4 '.repeat(MAX_BOOK_CHARS / 5)}*`;
  expect(moves.length).toBeLessThan(MAX_RAW_CHARS);
  parses.mockClear();
  const err = await saveBook({ name: 'many', color: 'white', pgn: moves }).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(BookTooBig);
  expect((err as BookTooBig).size).toBe(movesText(moves).length);
  expect(movesText('[Event "x"]\n\n1. e4 {Note} e5!? $5 2. Nf3 ; rest\n*')).toBe('e4 e5 Nf3');
  expect(parses).not.toHaveBeenCalled();
  // a Black file with notes on White's moves: compactPgn drops the "2..." after each note, so the floor drops move
  // numbers too, or a file that fits would be refused before it is read
  const black = Array.from({ length: 40 }, (_, i) => `[Event "g${i}"]\n\n1. e4 {a note on their move} 1... c5 2. Nf3 {another} 2... d6 *`).join('\n\n');
  expect(movesText(black).length).toBeLessThanOrEqual(compactPgn(black, 'black').length);
});

it('a dense file near the cap is kept as given where compacting would make it longer', async () => {
  // tight notation and no notes: compactPgn's "1. d4" and "[Event "?"]" only add
  const one = '1.d4 d5 2.c4 e6 3.Nc3 Nf6 4.Bg5 Be7 5.e3 O-O 6.Nf3 h6 7.Bh4 b6 8.cxd5 Nxd5 *\n';
  const raw = `${'[Event "Dense"]\n'}${one}`.repeat(Math.floor((MAX_BOOK_CHARS - 100) / (one.length + 16)));
  expect(raw.length).toBeGreaterThan(MAX_BOOK_CHARS * 0.95);
  expect(raw.length).toBeLessThanOrEqual(MAX_BOOK_CHARS);
  expect(compactPgn(raw, 'white').length).toBeGreaterThan(MAX_BOOK_CHARS); // would have been refused
  expect(bookSize(raw, 'white')).toBe(raw);
  const id = await saveBook({ name: 'Dense', color: 'white', pgn: raw }, 1000);
  expect((await loadBooks()).find((b) => b.id === id)?.pgn).toBe(raw);
}, 60_000);

it('a [FEN]-start game: numbered from its FEN, and a game of its own in the PGN export', () => {
  const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
  const { lines } = bookLines({ id: 'f', color: 'white', pgn: `[FEN "${fen}"]
[SetUp "1"]

3. Bb5 a6 4. Ba4 *` });
  expect(lines.map((l) => [l.san, l.from])).toEqual([['Bb5', fen], ['Ba4', fen]]);
  expect(numberedPath(lines[1].path, lines[1].from)).toBe('3. Bb5 a6');
  expect(numberedPath(['a6', 'Ba4'], 'r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3')).toBe('3... a6 4. Ba4');
  expect(numberedPath(['e4', 'e5', 'Nf3'])).toBe('1. e4 e5 2. Nf3');
  const std = bookLines({ id: 's', color: 'white', pgn: '1. e4 e5 2. Nf3 *' }).lines;
  expect(std.every((l) => l.from === undefined)).toBe(true);
  const pgn = repertoirePgn([...std, ...lines], 'white', 'Mine', () => '');
  expect(pgn).toContain('1. e4 e5 2. Nf3 *');
  expect(pgn).toContain(`[FEN "${fen}"]\n\n3. Bb5 a6 4. Ba4 *`);
});

it('150: the download gives back every line when it is imported again: files, answers added in the app, second answers, notes', async () => {
  await saveBook({ name: 'White', color: 'white', pgn: '1. e4 {Mine} e5 (1... c5 2. Nf3 (2. c3 d5)) 2. Nf3 Nc6 3. Bb5 (3. Bc4 Bc5) *' }, 1000);
  await saveBook({ name: 'Black', color: 'black', pgn: '1. e4 c5 2. Nf3 d6 *' }, 2000);
  await addLine('white', fenAfter(['e4']), 'e7e6', 'd2d4', 'Prepared', 3000); // a reply the file has no answer to
  await addLine('white', fenAfter(['e4']), 'c7c5', 'b1c3', 'Prepared', 3001); // a second answer
  await addLine('black', fenAfter([]), 'd2d4', 'g8f6', 'Prepared', 3002);
  await addLine('black', fenAfter(['e4', 'c5', 'Nf3', 'd6']), 'd2d4', 'c5d4', 'Prepared', 3003);
  const all = async () => { const { fileLines } = await loadRepertoire(4000); return fileLines.map((l) => [l.id, [l.answer, ...(l.alts ?? [])].sort(), l.comment]).sort(); };
  const { fileLines } = await loadRepertoire(4000), before = await all();
  expect(before).toHaveLength(9);
  const pgn = (['white', 'black'] as const).map((c) => repertoirePgn(fileLines, c, 'Mine', () => '')).join('\n');
  await db.settings.clear();
  await saveBook({ name: 'Back', color: 'white', pgn }, 5000); // one file with both colours: each game says whose it is
  expect(await all()).toEqual(before);
});

it('247, 248: a download teaches no move that was no answer, and keeps the refuted ones and the notes', async () => {
  await saveBook({ name: 'White', color: 'white', pgn: '1. e4 (1. d4? {Too slow} Nf6 2. c4 e5) (1. c4 {English}) 1... e5 2. Nf3 (2. Qh5?! {Early queen}) 2... Nc6 3. Bb5 *' }, 1000);
  await saveBook({ name: 'Black', color: 'black', pgn: '1. e4 c5 (1... f6?) 2. Nf3 d6 *' }, 1001);
  const { fileLines } = await loadRepertoire(4000);
  // lines from games: 1. d4, a slip the file refutes, on the way to one; a move no line asks for on the way to the other
  const game = (path: string[], answer: string): RepLine => {
    const c = new Chess(); path.forEach((s) => c.move(s));
    const fen = c.fen(), m = c.move(answer), uci = m.from + m.to;
    return { id: `white:${posKey(fen)}`, color: 'white', fen, path, uci, san: m.san, count: 2, reached: 2, drop: 0, weak: false, prefers: false, answer: uci };
  };
  const all = [...fileLines, game(['d4', 'd5'], 'c4'), game(['e4', 'd5', 'a3', 'dxe4'], 'Nc3'), game(['e4', 'd5', 'a3', 'dxe4', 'Nc3', 'Nf6'], 'Nxe4')];
  const asked = (lines: RepLine[]) => lines.map((l) => [l.id, [l.answer, ...(l.alts ?? [])].sort(), l.comment, l.notes, Object.entries(l.tries ?? {}).sort()]).sort();
  const pgn = (['white', 'black'] as const).map((c) => repertoirePgn(all, c, 'Mine', () => '')).join('\n');
  const back = bookLines({ id: 'b', color: 'white', pgn }).lines;
  expect(asked(back)).toEqual(asked(all));
  const start = back.find((l) => l.color === 'white' && !l.path.length && !l.from)!;
  expect([start.answer, start.alts, start.notes, Object.keys(start.tries!)]).toEqual(['e2e4', ['c2c4'], { c2c4: 'English' }, ['d2d4']]);
  expect(start.tries!.d2d4).toEqual({ line: '1. d4? Nf6 2. c4 e5', comment: 'Too slow' });
  // and once more: a second round trip changes nothing
  expect(asked(bookLines({ id: 'c', color: 'white', pgn: (['white', 'black'] as const).map((c) => repertoirePgn(back, c, 'Mine', () => '')).join('\n') }).lines)).toEqual(asked(all));
});

it('157: with a file for each colour, the first new lines come from both', async () => {
  await saveBook({ name: 'White', color: 'white', pgn: '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Nb8 10. d4 Nbd7 11. Nbd2 *' }, 1000);
  await saveBook({ name: 'Black', color: 'black', pgn: '1. d4 Nf6 2. c4 g6 3. Nc3 Bg7 *' }, 2000);
  const { due } = await loadRepertoire(3000);
  expect(due.slice(0, 6).map((l) => l.san)).toEqual(['e4', 'Nf6', 'Nf3', 'g6', 'Bb5', 'Bg7']);
});

it('no new lines in the last 2 days before a tournament or during it; started lines keep coming due', async () => {
  const { setTournament } = await import('@/lib/plan/tournament');
  const now = new Date(2026, 10, 13, 12).getTime(); // Friday 13 November 2026
  await saveBook({ name: 'Black vs 1.d4', color: 'black', pgn: PREP }, 1000);
  const { lines, due } = await loadRepertoire(now);
  expect(due).toHaveLength(7); // no event: all 7 are new and allowed
  await db.settings.put({ key: `repertoire:${lines[3].id}`, value: { due: now - 1, reps: 1, introducedAt: now - 864e5 } });
  for (const [start, days] of [['2026-11-15', 1], ['2026-11-12', 3]] as const) { // calm, then during
    await setTournament({ start, days, name: 'Invented Open' });
    expect((await loadRepertoire(now)).due.map((l) => l.id)).toEqual([lines[3].id]);
  }
  await setTournament({ start: '2026-11-25', days: 2, name: 'Invented Open' }); // far: new lines again
  expect((await loadRepertoire(now)).due).toHaveLength(7);
});

it('games held back for your own review make no repertoire line: it would show the engine verdict', async () => {
  const { heldBack } = await import('@/lib/review/self');
  await db.settings.bulkPut([{ key: 'selfReview', value: true }, { key: 'selfReviewSince', value: 0 }]);
  await db.games.bulkPut(['a', 'b'].map((id) => ({ id, source: 'lichess', speed: 'blitz', white: 'me', black: 'w', userColor: 'white', result: '*', date: 1, pgn: '', importedAt: 5, analysis: 'done' }) as never));
  const c = new Chess();
  const m = c.move('e4');
  await db.moves.bulkPut(['a', 'b'].map((gameId) => ({ gameId, ply: 1, fen: m.before, san: 'e4', uci: 'e2e4', winBefore: 50, winAfter: 50, bestUci: 'e2e4' }) as never));
  expect((await heldBack()).size).toBe(2);
  expect((await loadRepertoire(2000)).lines).toEqual([]);
});

it('W20: a move of yours marked ?, ?! or ?? is a refuted try: never accepted, and its variation brings no cards', () => {
  const pgn = '[Event "Tries"]\n\n1. e4 e5 2. Nf3 (2. Qh5? {Too early} 2... Nc6 3. Bc4 g6!) 2... Nc6 3. Bb5 (3. Bc4 $6) *';
  const stored = compactPgn(pgn, 'white');
  expect(stored).toContain('2. Qh5? {Too early} 2... Nc6 3. Bc4 g6!');
  expect(stored).toContain('(3. Bc4?!)');
  const { lines, moves, chapters, branches } = bookLines({ id: 't', color: 'white', pgn: stored });
  expect(lines.map((l) => [l.san, l.alts])).toEqual([['e4', undefined], ['Nf3', undefined], ['Bb5', undefined]]);
  expect(lines[1].tries).toEqual({ d1h5: { line: '2. Qh5? Nc6 3. Bc4 g6!', comment: 'Too early' } });
  expect(Object.keys(lines[2].tries!)).toEqual(['f1c4']);
  const at = (sans: string[]) => moves.get(`white:${posKey(fenAfter(sans))}`);
  expect(at(['e4', 'e5'])?.has('d1h5')).toBe(false); // a game playing it left the file
  expect(at(['e4', 'e5', 'Qh5'])?.has('b8c6')).toBe(true); // the opponent's reply stays
  expect(at(['e4', 'e5', 'Qh5', 'Nc6'])).toBeUndefined(); // your move inside the refutation is no move of the file's
  expect(branches).toBe(1);
  expect(chapters[0].paths).toHaveLength(1); // line mode never plays a refuted try
  // a copy saved before marks were kept reads as it did
  expect(bookLines({ id: 'o', color: 'white', pgn: '1. e4 e5 2. Nf3 (2. Qh5 Nc6) 2... Nc6 *' }).lines[1].alts).toEqual(['d1h5']);
});

it('W21: new cards come shallowest first; a book drilled to move N leaves deeper moves to line mode', async () => {
  const deep = '[Event "QGD"]\n\n1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 5. e3 O-O 6. Nf3 h6 7. Bh4 b6 8. cxd5 Nxd5 9. Bxe7 Qxe7 10. Nxd5 exd5 11. Rc1 Be6 12. Qa4 c5 *\n\n[Event "Other"]\n\n1. d4 Nf6 2. Nf3 *';
  const id = await saveBook({ name: 'QGD', color: 'white', pgn: deep }, 1000);
  const all = await loadRepertoire(2000);
  expect(all.lines.slice(0, 4).map((l) => l.san)).toEqual(['d4', 'c4', 'Nf3', 'Nc3']); // move 2 of both chapters before move 3
  expect(all.lines).toHaveLength(13);
  const { setBookDepth } = await import('./repertoire');
  await setBookDepth(id, 10);
  const cut = await loadRepertoire(2000);
  expect(cut.lines.map((l) => l.san)).not.toContain('Rc1');
  expect(cut.lines).toHaveLength(11);
  expect(cut.fileLines).toHaveLength(13);
  expect(cut.books[0]).toMatchObject({ depth: 10, moves: 13 });
  await setBookDepth(id, undefined);
  expect((await loadRepertoire(2000)).lines).toHaveLength(13);
});

it('W22: a new version keeps the id, name and the cards of moves it still gives', async () => {
  const { replaceBook } = await import('./repertoire');
  const id = await saveBook({ name: 'Black vs 1.d4', color: 'black', pgn: PREP }, 1000);
  const { lines } = await loadRepertoire(2000);
  const by = (sans: string[]) => lines.find((l) => posKey(l.fen) === posKey(fenAfter(sans)))!.id;
  const nf6 = by(['d4']), e6 = by(['d4', 'Nf6', 'c4']), d5 = by(['d4', 'Nf6', 'Nf3']), e5 = by(['c4']);
  for (const x of [nf6, e6, d5, e5]) await db.settings.put({ key: `repertoire:${x}`, value: { due: 5000, reps: 1 } });
  const gone = await replaceBook(id, '[Event "Black: v2"]\n\n1. d4 Nf6 2. c4 (2. Nf3 d5) 2... g6 3. Nc3 Bg7 *');
  expect(gone).toBe(2); // ...e6 is now ...g6, and 1. c4 is gone
  const keys = (await db.settings.where('key').startsWith('repertoire:').primaryKeys()).map((k) => String(k).slice(11)).sort();
  expect(keys).toEqual([nf6, d5].sort());
  expect(await loadBooks()).toMatchObject([{ id, name: 'Black vs 1.d4', color: 'black', at: 1000 }]);
  const after = await loadRepertoire(3000);
  expect(after.lines.map((l) => l.san)).toEqual(['Nf6', 'g6', 'd5', 'Bg7']);
});

it('W23: a fresh tab reads the parsed book from its cache row, and parses a changed book again', async () => {
  const id = await saveBook({ name: 'Black vs 1.d4', color: 'black', pgn: PREP }, 1000);
  expect((await db.settings.get(`repbook-parsed:${id}`))?.value).toMatchObject({ branches: 4 });
  const before = (await loadRepertoire(2000)).lines.map((l) => l.id);
  vi.resetModules(); // a fresh tab: nothing in memory
  const fresh = await import('./repertoire');
  const tree = await import('@/lib/pgn/tree');
  const freshDb = (await import('@/lib/db')).db;
  try {
    vi.mocked(tree.parsePgnTree).mockClear();
    const again = await fresh.loadRepertoire(2000);
    expect(tree.parsePgnTree).not.toHaveBeenCalled();
    expect(again.lines.map((l) => l.id)).toEqual(before);
    expect(again.files.size).toBeGreaterThan(0);
    // a sync brings a changed copy: parsed again
    await freshDb.settings.put({ key: `repbook:${id}`, value: { name: 'Black vs 1.d4', color: 'black', pgn: '1. d4 d5 *', at: 1000 } });
    expect((await fresh.loadRepertoire(2000)).lines.filter((l) => l.book).map((l) => l.san)).toEqual(['d5']);
    expect(tree.parsePgnTree).toHaveBeenCalledTimes(1);
  } finally {
    freshDb.close();
  }
});

it('a generated 1 MB annotated file: every move of yours read, shallowest first', async () => {
  // invented games: deterministic moves, long notes on the opponent's moves, signs and notes on yours
  const games: string[] = [];
  const mine = new Set<string>();
  for (let g = 0, size = 0; size < 1_000_000; g++) {
    const c = new Chess();
    const out: string[] = [];
    for (let p = 0; p < 20; p++) {
      const ms = c.moves();
      const san = ms[(g * 7 + p * 13 + g * p) % ms.length];
      const white = c.turn() === 'w';
      if (white) mine.add(`white:${posKey(c.fen())}`);
      c.move(san);
      out.push(white ? `${p / 2 + 1}. ${san}! {Mine ${g}.${p}}` : `${san} {${`An invented note on their move ${g}.${p}. `.repeat(12)}}`);
    }
    games.push(`[Event "Game ${g}"]\n[Annotator "?"]\n\n${out.join(' ')} *`);
    size += games[g].length + 2;
  }
  const raw = games.join('\n\n');
  expect(raw.length).toBeGreaterThan(1_000_000);
  const id = await saveBook({ name: 'Large', color: 'white', pgn: raw }, 1000);
  const stored = (await loadBooks()).find((b) => b.id === id)!;
  expect(stored.pgn.length).toBeLessThan(raw.length / 4);
  const { lines } = bookLines({ id, color: 'white', pgn: stored.pgn });
  expect(new Set(lines.map((l) => l.id))).toEqual(mine);
  const moveNos = lines.map((l) => Number(l.fen.split(' ')[5]));
  expect(moveNos).toEqual([...moveNos].sort((a, b) => a - b));
}, 120_000);

it('two tabs at once: neither loses the other\'s edit of the prepared lines, the day\'s chapters or a file', async () => {
  const start = fenAfter([]);
  await Promise.all([addLine('black', start, 'e2e4', 'e7e5', 'Prepared', 1), addLine('black', start, 'd2d4', 'g8f6', 'Prepared', 2)]);
  const [mine] = await loadBooks();
  expect(bookLines(mine).lines.map((l) => l.san).sort()).toEqual(['Nf6', 'e5']);
  // drilling depth set while the prepared book gets another line
  await Promise.all([setBookDepth(mine.id, 10), addLine('black', start, 'c2c4', 'e7e5', 'Prepared', 4)]);
  const [after] = await loadBooks();
  expect(after.depth).toBe(10);
  expect(after.pgn).toContain('c4 e5');

  const now = new Date(2026, 0, 5, 12).getTime();
  await Promise.all([learnNow(['a'], now), learnNow(['b'], now)]);
  expect((await db.settings.get('repLearn'))?.value).toMatchObject({ ids: ['a', 'b'] });

  // a new version of a file takes a moment to parse: what was set meanwhile stays
  const id = await saveBook({ name: 'Black', color: 'black', pgn: PREP }, 5);
  await Promise.all([replaceBook(id, '1. d4 d5 *'), setBookDepth(id, 15)]);
  expect((await loadBooks()).find((b) => b.id === id)).toMatchObject({ pgn: '1. d4 d5 *', depth: 15 });
});
