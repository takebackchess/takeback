import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { Chess } from 'chess.js';
import { db } from '@/lib/db';
import { addLine, bookLines, dueLines, learnNow, loadCards, loadRepertoire, MAX_BOOK_CHARS, prepReach, reviewLine, setNewPerDay, sheetReach, type FileMoves } from './repertoire';
import { fenMove, leftFile, replyChoices } from './leftFile';
import { cloudEval } from '@/lib/engine/cloud';
import type { GameRow, MoveRow } from '@/lib/types';

// an invented White file: 1. d4 d5 2. c4, or 1... Nf6 2. c4 g6 3. Nc3
const FILE = '[Event "White: invented"]\n\n1. d4 d5 (1... Nf6 2. c4 g6 3. Nc3) 2. c4 *';
const files = (): FileMoves => bookLines({ id: 'f', color: 'white', pgn: FILE }).moves;
const game = (id: string, userColor: 'white' | 'black' = 'white') => ({ id, userColor, white: 'Me', black: 'Opponent A', date: 1 }) as unknown as GameRow;
function rows(gameId: string, sans: string[]): MoveRow[] {
  const c = new Chess();
  return sans.map((san, i) => { const fen = c.fen(); const m = c.move(san); return { gameId, ply: i + 1, fen, san: m.san, uci: m.from + m.to, bestUci: i === 3 ? 'c1f4' : undefined }; });
}

vi.mock('@/lib/engine/cloud', () => ({ cloudEval: vi.fn(async () => null) }));

beforeEach(async () => { await db.delete(); await db.open(); });

it('finds where a game left the file and whose move it was', () => {
  expect(leftFile(game('a'), rows('a', ['d4', 'Nf6', 'Nf3']), files())).toMatchObject({ who: 'you', ply: 3, san: 'Nf3', file: ['c4'] });
  const them = leftFile(game('b'), rows('b', ['d4', 'e6', 'c4', 'b6']), files());
  expect(them).toMatchObject({ who: 'them', ply: 2, san: 'e6', opponent: 'Opponent A' });
  expect(them!.yours?.uci).toBe('c2c4'); // your move in the game after theirs
  // past the end of the file (after 2. c4) is no departure
  expect(leftFile(game('c'), rows('c', ['d4', 'd5', 'c4', 'e6']), files())).toBeUndefined();
  // a black game never meets a white file
  expect(leftFile(game('d', 'black'), rows('d', ['e4', 'e5']), files())).toBeUndefined();
  expect(fenMove(rows('e', ['d4', 'd5'])[1].fen, 'd5')).toBe('1...d5');
  // a set-up position with Black to move numbers from its FEN, not from White's first move
  expect(fenMove('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 3 11', 'Nd4')).toBe('11...Nd4');
  expect(fenMove('8/8/8/8/8/8/8/K6k w - - 0 40', 'Kb2')).toBe('40.Kb2');
});

it('"Prepare this position" offers the move you played and the engine top moves, with evaluation and depth', async () => {
  const them = leftFile(game('b'), rows('b', ['d4', 'e6', 'c4', 'b6']).map((m) => (m.ply === 3 ? { ...m, score: { cp: 30 }, depth: 18, bestUci: 'e2e4' } : m)), files())!;
  const after = them.yours!.fen;
  // no cloud: the stored analysis gives its one move
  await db.evals.put({ fen: after, depth: 24, bestUci: 'e2e4', score: { cp: 45 }, pv: ['e2e4'] });
  expect(await replyChoices(them, false)).toEqual([
    { uci: 'c2c4', san: 'c4', played: true, score: { cp: 30 }, depth: 18 },
    { uci: 'e2e4', san: 'e4', score: { cp: 45 }, depth: 24 },
  ]);
  expect(cloudEval).not.toHaveBeenCalled();
  // the cloud's three lines, your move among them: named once, as yours, with the cloud's evaluation
  vi.mocked(cloudEval).mockResolvedValueOnce({ depth: 40, lines: [{ score: { cp: 50 }, pv: ['e2e4'] }, { score: { cp: 40 }, pv: ['c2c4'] }, { score: { cp: 20 }, pv: ['g1f3'] }] });
  expect((await replyChoices(them, true)).map((r) => [r.san, r.played ?? false, r.score?.cp, r.depth])).toEqual([
    ['c4', true, 40, 40], ['e4', false, 50, 40], ['Nf3', false, 20, 40],
  ]);
  // nothing stored and no cloud: the game's own engine move
  await db.evals.clear();
  expect((await replyChoices(them, false)).map((r) => [r.san, r.depth])).toEqual([['c4', 18], ['e4', 18]]);
});

it('splits a file into chapters, each with its lines from the start', () => {
  const { chapters } = bookLines({ id: 'f', color: 'white', pgn: `${FILE}\n\n[Event "Two"]\n[ChapterName "English"]\n\n1. c4 e5 *` });
  expect(chapters.map((c) => [c.key, c.name, c.paths.length])).toEqual([['f:0', 'White: invented', 2], ['f:1', 'English', 1]]);
  expect(chapters[0].paths[1]).toEqual({ from: new Chess().fen(), moves: ['d2d4', 'g8f6', 'c2c4', 'g7g6', 'b1c3'] });
  expect(chapters[0].ids).toHaveLength(4); // 1. d4, 2. c4 after 1... d5, 2. c4 after 1... Nf6, 3. Nc3
});

it('"Learn this chapter now" lets its new lines in past the cap, and they do not use the cap up', () => {
  const many = Array.from({ length: 15 }, (_, i) => ({ id: `l${i}` }) as never);
  const now = new Date(2026, 11, 2, 12).getTime();
  expect(dueLines(many, {}, now, 5)).toHaveLength(5);
  const learn = new Set(['l10', 'l11', 'l12']);
  expect(dueLines(many, {}, now, 5, learn)).toHaveLength(8);
  // learnt today: still 5 other new lines
  const cards = Object.fromEntries([...learn].map((id) => [id, { due: now + 1e6, introducedAt: now - 1 }]));
  expect(dueLines(many, cards as never, now, 5, learn)).toHaveLength(5);
});

it('stores the pace and the chapter to learn; the prep sheet puts its positions first', async () => {
  const now = new Date(2026, 11, 2, 12).getTime();
  await db.settings.put({ key: 'repbook:f', value: { name: 'W', color: 'white', pgn: FILE, at: 1 } });
  await setNewPerDay(99);
  expect((await loadRepertoire(now)).perDay).toBe(30);
  await setNewPerDay(1);
  const { lines, due } = await loadRepertoire(now);
  expect(due).toHaveLength(4); // 4 lines, cap 5
  await learnNow([lines[3].id], now);
  expect((await loadRepertoire(now)).due.map((l) => l.id)).toContain(lines[3].id);
  // a sheet whose opponent answers 1. d4 with 1... Nf6: the lines after it come first
  const c = new Chess();
  const fen = (c.move('d4'), c.fen());
  const after = (c.move('Nf6'), c.fen());
  const sheet = { key: 'prep:x', event: 'E', name: 'Opponent C', at: 5, sides: [{ you: 'white' as const, branches: [{ path: ['d4'], fen, after, san: 'Nf6', uci: 'g8f6', games: 5, weight: 5, share: 1, score: 0.5 }] }] };
  const reach = prepReach([sheet]);
  expect(lines.filter((l) => reach.has(l.id)).map((l) => l.san)).toEqual(['d4', 'c4']);
  // read once per sheet and save time: the same set again, a new one after the sheet is saved again
  expect(sheetReach(sheet)).toBe(sheetReach(sheet));
  expect(sheetReach({ ...sheet, at: 6 })).not.toBe(sheetReach(sheet));
  expect([...sheetReach(sheet)]).toEqual([...reach]);
});

it('"Prepare this position" adds the opponent move and your answer to the additions book', async () => {
  const c = new Chess();
  c.move('d4');
  await addLine('white', c.fen(), 'e7e6', 'c2c4', 'Prepared');
  await addLine('white', c.fen(), 'b7b6', 'e2e4', 'Prepared', 2);
  const { books, lines } = await loadRepertoire();
  expect(books).toMatchObject([{ id: 'mine-white', name: 'Prepared', moves: 2 }]);
  expect(lines.map((l) => [l.reply, l.answer])).toEqual([['e7e6', 'c2c4'], ['b7b6', 'e2e4']]);
  // one chapter for all of them, each line from its own position
  expect(books[0].chapters).toHaveLength(1);
  expect(books[0].chapters[0].paths.map((p) => p.moves)).toEqual([['e7e6', 'c2c4'], ['b7b6', 'e2e4']]);
});

it('"Prepare this position" keeps the additions book under the size of one repertoire', async () => {
  const c = new Chess();
  c.move('d4');
  await db.settings.put({ key: 'repbook:mine-white', value: { name: 'Prepared', color: 'white', pgn: `[Event "x"]

1. e4 {${'x'.repeat(MAX_BOOK_CHARS)}} *`, at: 1 } });
  await expect(addLine('white', c.fen(), 'e7e6', 'c2c4', 'Prepared')).rejects.toThrow('size');
});

it('a line failed in line mode is no new line let in: the day keeps its room for new lines', async () => {
  const now = new Date(2026, 11, 2, 12).getTime();
  await reviewLine({ id: 'white:x', answer: 'd2d4' }, false, 0, now, false);
  const card = (await loadCards())['white:x'];
  expect(card.introducedAt).toBeUndefined();
  expect(dueLines([{ id: 'a' }, { id: 'b' }] as never, { 'white:x': card }, now, 2)).toHaveLength(2);
  // a card drilled from the queue is introduced as before
  await reviewLine({ id: 'white:y', answer: 'd2d4' }, true, 0, now);
  expect((await loadCards())['white:y'].introducedAt).toBe(now);
});
