import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { db } from '@/lib/db';
import { bookLines, loadBooks, loadRepertoire, posKey, type FileMoves } from './repertoire';
import { leftFile } from './leftFile';
import { findRepair, gapRepair, laterCheck, laterMoves, loadRepairs, markPlayedOut, practiseHref, repairLine, repairPlayOut } from './repair';
import type { GameRow, MistakeRow, MoveRow } from '@/lib/types';

// an invented White file: 1. d4 d5 2. c4, or 1... Nf6 2. c4 g6 3. Nc3
const FILE = '[Event "White: invented"]\n\n1. d4 d5 (1... Nf6 2. c4 g6 3. Nc3) 2. c4 *';
const files = (): FileMoves => bookLines({ id: 'f', color: 'white', pgn: FILE }).moves;
const none: FileMoves = new Map();
const game = (id: string, date = 1, userColor: 'white' | 'black' = 'white') => ({ id, userColor, white: 'Me', black: 'Opponent A', date, analysis: 'done' }) as unknown as GameRow;
function rows(gameId: string, sans: string[], more: Record<number, Partial<MoveRow>> = {}): MoveRow[] {
  const c = new Chess();
  return sans.map((san, i) => { const fen = c.fen(); const m = c.move(san); return { gameId, ply: i + 1, fen, san: m.san, uci: m.from + m.to, ...more[i + 1] }; });
}
const error = (gameId: string, ply: number) => ({ id: `${gameId}:${ply}`, gameId, ply, tags: ['opening_error'] }) as unknown as MistakeRow;
const find = (g: GameRow, ms: MoveRow[], mistakes: MistakeRow[], f: FileMoves) => findRepair(g, ms, mistakes, leftFile(g, ms, f), f);

beforeEach(async () => { await db.delete(); await db.open(); });

it('where you left your file, the right move is the file\'s', () => {
  const ms = rows('a', ['d4', 'Nf6', 'Nf3'], { 3: { bestUci: 'c1g5' } });
  expect(find(game('a'), ms, [], files())).toMatchObject({ id: `white:${posKey(ms[2].fen)}`, ply: 3, played: 'Nf3', answer: 'c2c4', san: 'c4', file: ['c4'], before: ms[1].fen, reply: 'g8f6' });
});

it('with no file there, the right move is the stored analysis of the first opening error', () => {
  const ms = rows('a', ['e4', 'e5', 'Ke2', 'Nc6', 'Ke1'], { 3: { bestUci: 'g1f3', bestLine: ['Nf3', 'Nc6'] }, 5: { bestUci: 'g1f3' } });
  const r = find(game('a'), ms, [error('a', 5), error('a', 3)], none)!;
  expect(r).toMatchObject({ ply: 3, played: 'Ke2', answer: 'g1f3', san: 'Nf3', line: ['Nf3', 'Nc6'], before: ms[1].fen, reply: 'e7e5', gameId: 'a' });
  expect(r.file).toBeUndefined();
  // nothing stored for the move: nothing honest to offer
  expect(find(game('a'), rows('a', ['e4', 'e5', 'Ke2']), [error('a', 3)], none)).toBeUndefined();
  // a new line starts with the opponent's move: White's first move gets none
  expect(find(game('a'), rows('a', ['f3'], { 1: { bestUci: 'e2e4' } }), [error('a', 1)], none)).toBeUndefined();
  // a mistake in the opening counts whatever its tag; one after it does not
  expect(find(game('a'), ms, [error('a', 5), { ...error('a', 3), tags: ['hung_piece'], phase: 'opening' }], none)?.ply).toBe(3);
  expect(find(game('a'), ms, [{ ...error('a', 3), tags: ['hung_piece'], phase: 'middlegame' }], none)).toBeUndefined();
  // no opening error and no file: no repair
  expect(find(game('a'), ms, [], none)).toBeUndefined();
});

it('after the opponent left your file, your answer is the stored best move, else the move you played', () => {
  const ms = rows('b', ['d4', 'e6', 'c4', 'b6'], { 3: { bestUci: 'e2e4' } });
  expect(find(game('b'), ms, [], files())).toMatchObject({ ply: 3, played: 'c4', san: 'e4', before: ms[1].fen, reply: 'e7e6' });
  expect(find(game('b'), rows('b', ['d4', 'e6', 'c4', 'b6']), [], files())).toMatchObject({ ply: 3, played: 'c4', san: 'c4' });
  // an opening error after it comes first: that is where the game went wrong
  const late = rows('b', ['d4', 'e6', 'c4', 'b6', 'Kd2'], { 5: { bestUci: 'b1c3' } });
  expect(find(game('b'), late, [error('b', 5)], files())).toMatchObject({ ply: 5, san: 'Nc3' });
});

it('a move your file gives is never called wrong', () => {
  const ms = rows('c', ['d4', 'd5', 'c4', 'e6'], { 3: { bestUci: 'g1f3' } });
  expect(find(game('c'), ms, [error('c', 3)], files())).toBeUndefined();
});

it('a gap becomes a repair: the opponent\'s reply, then your answer', () => {
  const start = new Chess().fen();
  const r = gapRepair('black', start, 'e4', 'c5')!;
  expect(r).toMatchObject({ color: 'black', answer: 'c7c5', san: 'c5', before: start, reply: 'e2e4' });
  expect(r.id).toBe(`black:${posKey(r.fen)}`);
  expect(gapRepair('black', start, 'e5', 'c5')).toBeUndefined();
});

it('the repair adds the line once, keeps its first time, and leads to practice and one play-out', async () => {
  const ms = rows('a', ['e4', 'e5', 'Ke2'], { 3: { bestUci: 'g1f3' } });
  const r = find(game('a'), ms, [error('a', 3)], none)!;
  await repairLine(r, 'Prepared', 100);
  await repairLine(r, 'Prepared', 200); // pressed again: no second copy, the first time stays
  const [book] = await loadBooks();
  expect(book.pgn.match(/\[Event/g)).toHaveLength(1);
  const { lines } = await loadRepertoire(300);
  expect(lines.find((l) => l.id === r.id)).toMatchObject({ san: 'Nf3', reply: 'e7e5' });
  expect(await loadRepairs()).toEqual([{ id: r.id, fen: r.fen, answer: 'g1f3', at: 100, gameId: 'a', ply: 3 }]);
  expect(new URLSearchParams(practiseHref(r.id).split('?')[1]).get('line')).toBe(r.id);
  const q = new URLSearchParams(repairPlayOut((await loadRepairs())[0])!.split('?')[1]);
  expect(repairPlayOut({ id: r.id, fen: r.fen, answer: 'a1a8' })).toBeUndefined();
  expect([q.get('fen'), q.get('side'), q.get('repair')]).toEqual([new Chess(ms[2].fen).move('Nf3').after, 'w', r.id]);
  await markPlayedOut(r.id, 400);
  await markPlayedOut(r.id, 500);
  expect((await loadRepairs())[0].playedOut).toBe(400);
  // a position your file already answers gets no new line, only the note
  await db.delete(); await db.open();
  await repairLine({ ...r, before: undefined, reply: undefined }, 'Prepared', 100);
  expect(await loadBooks()).toEqual([]);
  expect(await loadRepairs()).toHaveLength(1);
});

it('the later check counts the games after the repair that reached the position, and your move there', async () => {
  const before = rows('old', ['e4', 'e5', 'Ke2']);
  const r = { id: `white:${posKey(before[2].fen)}`, answer: 'g1f3', at: 100 };
  const games = [game('old', 50), game('right', 200), game('wrong', 300), game('other', 400), game('undated', 500), game('black', 600, 'black')];
  (games[4] as { undated?: true }).undated = true;
  const moves = [...before, ...rows('right', ['e4', 'e5', 'Nf3']), ...rows('wrong', ['e4', 'e5', 'Ke2']), ...rows('other', ['d4', 'd5', 'c4']),
    ...rows('undated', ['e4', 'e5', 'Nf3']), ...rows('black', ['e4', 'e5', 'Nf3'])];
  expect(laterCheck(r, games, moves)).toEqual({ reached: 2, played: 1 });
  // another move your file gives there counts as the repaired one
  expect(laterCheck(r, games, moves, ['e1e2'])).toEqual({ reached: 2, played: 2 });
  // not reached yet: the usual answer
  expect(laterCheck({ ...r, at: 300 }, games, moves)).toEqual({ reached: 0, played: 0 });
  await db.games.bulkPut(games);
  await db.moves.bulkPut(moves);
  const stored = await laterMoves([{ ...r, fen: before[2].fen }], games);
  expect(new Set(stored.map((m) => m.gameId))).toEqual(new Set(['right', 'wrong', 'other', 'undated', 'black']));
  expect(laterCheck(r, games, stored)).toEqual({ reached: 2, played: 1 });
  expect(await laterMoves([], games)).toEqual([]);
});

it('a PGN game has a day and no hour: on the day of the repair it counts if it was imported after it', () => {
  const [, , ke2] = rows('x', ['e4', 'e5', 'Ke2']);
  const at = new Date(2026, 0, 5, 18).getTime(); // repaired in the evening
  const r = { id: `white:${posKey(ke2.fen)}`, answer: 'g1f3', at };
  const pgn = (id: string, day: number, importedAt: number) => ({ ...game(id, Date.UTC(2026, 0, day, 10)), source: 'pgn', importedAt }) as GameRow;
  const games = [pgn('later', 5, at + 1), pgn('before', 5, at - 1), pgn('yesterday', 4, at + 1), pgn('tomorrow', 6, at + 1)];
  const moves = games.flatMap((g) => rows(g.id, ['e4', 'e5', 'Nf3']));
  expect(laterCheck(r, games, moves)).toEqual({ reached: 2, played: 2 });
  // repaired early in the morning: the day's stamp (10:00 UTC) is past the repair, but a game already imported was before it
  const early = Date.UTC(2026, 0, 5, 9);
  if (new Date(early).getDate() === 5) expect(laterCheck({ ...r, at: early }, [pgn('before', 5, early - 1)], rows('before', ['e4', 'e5', 'Nf3']))).toEqual({ reached: 0, played: 0 });
});

it('laterMoves reads the same games as laterCheck counts', async () => {
  const at = new Date(2026, 0, 5, 18).getTime();
  await db.moves.bulkPut(rows('later', ['e4', 'e5', 'Nf3']));
  const g = { ...game('later', Date.UTC(2026, 0, 5, 10)), source: 'pgn', importedAt: at + 1 } as GameRow;
  expect(await laterMoves([{ id: 'x', fen: '', answer: 'g1f3', at }], [g])).toHaveLength(3);
});
