import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { db } from '@/lib/db';
import { buildRepertoire, posKey } from '@/lib/openings/repertoire';
import { formatters } from '@/lib/i18n/format';
import { deleteSheet, edges, movesByPosition, movesText, openingPlies, opponentBranches, pgnGames, playedOnce, prepPgn, prepRows, savedSheets, saveSheet, sheetFromParam, sheetId, SMALL_SAMPLE, theirOpenings, withAnswers, yourOpenings, yourScores } from './prep';
import { ecoFamily } from '@/lib/openings';
import type { GameRow, MoveRow } from '@/lib/types';

// the opponent's games: their colour, the result and the moves
const DAY = 864e5;
const theirs = (id: string, userColor: 'white' | 'black', result: GameRow['result'], pgn: string, date = 0) =>
  ({ id, userColor, result, pgn, date, importedAt: 0, analysis: 'pending' }) as unknown as GameRow;

// your own analysed games, as the repertoire reads them
function mine(gameId: string, sans: string[], best: Record<number, string> = {}, drop: Record<number, number> = {}): MoveRow[] {
  const c = new Chess();
  return sans.map((san, i) => {
    const fen = c.fen();
    const m = c.move(san);
    return { gameId, ply: i + 1, fen, san: m.san, uci: m.from + m.to, winBefore: 50, winAfter: 50 - (drop[i + 1] ?? 0), bestUci: best[i + 1] ?? m.from + m.to };
  });
}
const myGame = (id: string) => ({ id, date: 1, userColor: 'white', pgn: '', importedAt: 0, analysis: 'done', result: '*' }) as unknown as GameRow;

const opp = [
  theirs('a', 'black', '0-1', '1. e4 c5 2. Nf3 d6 3. d4 cxd4'),
  theirs('b', 'black', '1-0', '1. e4 c5 2. Nf3 Nc6'),
  theirs('c', 'black', '1/2-1/2', '1. e4 c5 2. Nc3 Nc6'), // 2.Nc3 is in one game: shown, a sample this small needs 1
  theirs('e', 'black', '1/2-1/2', '1. e4 c5 2. Nf3 Nc6'),
  theirs('f', 'black', '0-1', '1. e4 c5 2. Nf3 e6', -90 * DAY), // a game 90 days old counts half
  theirs('d', 'white', '1-0', '1. d4 d5'), // they had White: not a game against your colour
];

it('they answer 1.e4 with c5 in every game: c5 at 100%, linked to your e4 / c5 line', () => {
  const lines = buildRepertoire([myGame('x'), myGame('y')], [...mine('x', ['e4', 'c5', 'Nf3']), ...mine('y', ['e4', 'c5', 'Nf3'])]);
  const branches = opponentBranches(opp, 'white', lines, 0);
  // weights 1, 1, 1, 1, 0.5 (for the order only); points 1, 0, 0.5, 0.5, 1: 3 of 5, exactly
  expect(branches[0]).toMatchObject({ path: ['e4'], san: 'c5', games: 5, weight: 4.5, share: 1, score: 0.6, you: { san: 'Nf3' } });
  expect(branches[0].you!.best).toBeUndefined();
  // after 2.Nf3 (4 games): Nc6 and d6 by recency, then 2.Nc3 Nc6 and 3.d4 cxd4, reached once each; 5 games is an
  // over-the-board volume, so e6, a third choice in the old game, shows too
  expect(branches.slice(1).map((b) => [b.path.join(' '), b.san, b.games, b.share])).toEqual([
    ['e4 c5 Nf3', 'Nc6', 2, 0.5], ['e4 c5 Nf3', 'd6', 1, 0.25], ['e4 c5 Nc3', 'Nc6', 1, 1], ['e4 c5 Nf3 d6 d4', 'cxd4', 1, 1], ['e4 c5 Nf3', 'e6', 1, 0.25]]);
  expect(branches.some((b) => b.san === 'd5')).toBe(false);
  expect(movesText([...branches[0].path, branches[0].san])).toBe('1. e4 c5');

  const pgn = prepPgn(branches, 'white', 'Prep', (s) => `hole: ${s}`, lines);
  expect(pgn).toContain('1. e4 c5 2. Nf3');
  expect(pgn).toContain('[White "Me"]');
});

it('a hole names the engine move; no line when you never reached the position', () => {
  const lines = buildRepertoire([myGame('x'), myGame('y')],
    [...mine('x', ['e4', 'c5', 'f3'], { 3: 'g1f3' }, { 3: 12 }), ...mine('y', ['e4', 'c5', 'f3'], { 3: 'g1f3' }, { 3: 12 })]);
  const branches = opponentBranches(opp, 'white', lines, 0);
  expect(branches[0].you).toEqual({ san: 'f3', best: 'Nf3' });
  expect(opponentBranches(opp, 'white', [])[0].you).toBeUndefined();
  expect(prepPgn(branches, 'white', 'Prep', (s) => `hole: ${s}`, lines)).toContain('Nf3 {hole: f3}');
});

it('you play Black: only their White games count, unfinished ones are left out', () => {
  const d4 = ['1', '2', '3'].map((id) => theirs(id, 'white', '0-1', '1. d4 Nf6'));
  const b = opponentBranches([...opp, ...d4, theirs('u', 'white', '*', '1. e4 e5')], 'black', [], 0);
  expect(b).toEqual([expect.objectContaining({ path: [], san: 'd4', games: 4, share: 1, score: 0.25 })]);
});

it('recent games weigh more: what they play now comes first, the raw count stays', () => {
  const old = ['1', '2', '3', '4', '5'].map((id) => theirs(id, 'black', '1-0', '1. e4 e5', -365 * DAY));
  const now = ['6', '7', '8', '9'].map((id) => theirs(id, 'black', '1-0', '1. e4 c5'));
  const b = opponentBranches([...old, ...now], 'white', [], 0);
  expect(b.map((x) => [x.san, x.games])).toEqual([['c5', 4], ['e5', 5]]);
  expect(b[0].share).toBe(4 / 9);
});

it('online keeps at most 24 branches, in positions 1 game in 25 reaches; a PGN keeps every move', () => {
  // 13 first moves of yours, 4 games each, two replies each: 26 candidates
  const yours = ['e4', 'd4', 'c4', 'Nf3', 'g3', 'b3', 'f4', 'Nc3', 'e3', 'd3', 'a3', 'h3', 'c3'];
  const games = yours.flatMap((m, i) => [0, 1, 2, 3].map((k) => theirs(`${i}${k}`, 'black', '1-0', `1. ${m} ${k % 2 ? 'c5' : 'e5'}`)));
  expect(opponentBranches(games, 'white', [], 0)).toHaveLength(24);
  expect(opponentBranches(games, 'white', [], 0, true)).toHaveLength(26);
  // 100 games: a position needs 4 (52 of 1.e4 e5, 48 of 1.d4 split over 16 replies, 3 games each)
  const many = [...Array.from({ length: 52 }, (_, i) => theirs(`e${i}`, 'black', '1-0', '1. e4 e5')),
    ...Array.from({ length: 48 }, (_, i) => theirs(`d${i}`, 'black', '1-0', `1. d4 ${['d5', 'Nf6', 'e6', 'f5', 'g6', 'c5', 'd6', 'b6', 'c6', 'Nc6', 'e5', 'b5', 'a6', 'h6', 'a5', 'h5'][i % 16]}`))];
  expect(opponentBranches(many, 'white', [], 0).map((b) => b.san)).toEqual(['e5', 'd5', 'Nf6']);
  expect(opponentBranches(many.slice(0, 60), 'white', [], 0).map((b) => b.san)).toEqual(['e5', 'd5', 'Nf6']); // 60 games: 3
  // 26 games: a position needs 2 (1 in 25, rounded up), so a line reached once is left out
  const few = [...Array.from({ length: 25 }, (_, i) => theirs(`f${i}`, 'black', '1-0', '1. e4 e5')), theirs('lone', 'black', '1-0', '1. d4 d5')];
  expect(opponentBranches(few, 'white', [], 0).map((b) => b.san)).toEqual(['e5']);
});

it('a big PGN: their newest 500 games, the 200 most played branches; a sheet too big to sync is not saved', async () => {
  const firsts = ['a3', 'a4', 'b3', 'b4', 'c3', 'c4', 'd3', 'd4', 'e3', 'e4', 'f3', 'f4', 'g3', 'g4', 'h3', 'h4', 'Na3', 'Nc3', 'Nf3', 'Nh3'];
  const replies = ['a6', 'a5', 'b6', 'b5', 'c6', 'c5', 'd6', 'd5', 'e6', 'e5', 'f6', 'f5', 'g6', 'g5', 'h6', 'h5', 'Na6', 'Nc6', 'Nf6', 'Nh6'];
  // 400 one-game lines, and 1.e4 e5 in 20 more: 400 branches, capped at 200 with 1.e4 e5 first
  const games = [...firsts.flatMap((w, i) => replies.map((b, j) => theirs(`${i}-${j}`, 'black', '1-0', `1. ${w} ${b}`))),
    ...Array.from({ length: 20 }, (_, i) => theirs(`x${i}`, 'black', '1-0', '1. e4 e5'))];
  const branches = opponentBranches(games, 'white', [], 0, true);
  expect(branches).toHaveLength(200);
  expect([branches[0].san, branches[0].games]).toEqual(['e5', 21]);

  const pgn = Array.from({ length: 501 }, (_, i) =>
    `[Event "Club"]\n[White "Other"]\n[Black "Pat Quill"]\n[Result "1-0"]\n[Date "${2000 + Math.floor(i / 12)}.${String((i % 12) + 1).padStart(2, '0')}.01"]\n\n1. e4 e5 1-0`).join('\n\n');
  const rows = pgnGames(pgn, 'Pat Quill', 0);
  expect(rows).toHaveLength(500);
  expect(Math.min(...rows.map((r) => r.date))).toBe(Date.UTC(2000, 1, 1)); // the oldest, Jan 2000, is the one left out

  await db.settings.clear();
  const big = Array.from({ length: 2000 }, () => branches[0]);
  expect(await saveSheet({ event: 'Open R1', name: 'opp', at: 1, sides: [{ you: 'white', branches: big }] })).toBe(false);
  expect(await savedSheets()).toEqual([]);
  expect(await saveSheet({ event: 'Open R1', name: 'opp', at: 1, sides: [{ you: 'white', branches }] })).toBe(true);
});

it('openingPlies reads the first plies past headers, comments, variations and NAGs; not a set-up position', () => {
  const pgn = '[Event "x"]\n[White "a"]\n\n1. e4 {[%clk 0:03:00]} c5 (1... e5 2. Nf3 (2. f4)) 2. Nf3 $1 d6; a note\n3. d4 *';
  expect(openingPlies(pgn, 3)!.map((p) => p.san)).toEqual(['e4', 'c5', 'Nf3']);
  expect(openingPlies(pgn, 14)!.map((p) => p.uci)).toEqual(['e2e4', 'c7c5', 'g1f3', 'd7d6', 'd2d4']);
  expect(openingPlies('[FEN "8/8/8/8/8/8/8/K6k w - - 0 1"]\n\n1. Kb2 *', 14)).toBeNull();
  expect(openingPlies('1. e5 *', 14)).toBeNull();
});

it('a line deeper than the old 8 plies is prepped', () => {
  const deep = '1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Be3 e5';
  const b = opponentBranches(['1', '2', '3', '4'].map((id) => theirs(id, 'black', '1-0', deep)), 'white', [], 0);
  expect(b.some((x) => x.san === 'a6' && x.path.length === 9)).toBe(true);
});

it("pgnGames: the opponent's colour from their name, games without them left out", () => {
  const g = (w: string, b: string, r: string) => `[Event "x"]\n[White "${w}"]\n[Black "${b}"]\n[Result "${r}"]\n[Date "2025.01.02"]\n\n1. e4 c5 ${r}`;
  const rows = pgnGames([g('Roe, Sam', 'X', '1-0'), g('Y', 'sam roe', '0-1'), g('Y', 'Z', '*')].join('\n\n'), 'Sam Roe', 5);
  expect(rows.map((r) => [r.userColor, r.result, r.date])).toEqual([['white', '1-0', Date.UTC(2025, 0, 2)], ['black', '0-1', Date.UTC(2025, 0, 2)]]);
});

it('sheets save under an event name, the same event and opponent replacing the old one, and delete', async () => {
  await db.settings.clear();
  const sides = [{ you: 'white' as const, branches: [] }];
  await saveSheet({ event: 'Club championship R3', name: 'opp', at: 1, sides });
  await saveSheet({ event: 'Weekend open R1', name: 'other', at: 2, sides });
  await saveSheet({ event: 'club championship r3 ', name: 'OPP', at: 3, sides });
  const list = await savedSheets();
  expect(list.map((s) => [s.event, s.name, s.at])).toEqual([['club championship r3', 'OPP', 3], ['Weekend open R1', 'other', 2]]);
  await db.settings.put({ key: 'prep:junk', value: { event: 1 } }); // a malformed synced row is ignored
  await deleteSheet(list[1].key);
  expect((await savedSheets()).map((s) => s.name)).toEqual(['OPP']);
});

it("the next round's opponent at the same event gets a sheet of their own", async () => {
  await db.settings.clear();
  const sides = [{ you: 'white' as const, branches: [] }];
  await saveSheet({ event: 'Spring open', name: 'Opp A', at: 1, sides }); // round 1
  await saveSheet({ event: 'Spring open', name: 'Opp B', at: 2, sides }); // round 2, the same event name from the plan
  const list = await savedSheets();
  expect(list.map((s) => s.name)).toEqual(['Opp B', 'Opp A']);
  expect(new Set(list.map((s) => s.key)).size).toBe(2);
  await deleteSheet(list[0].key);
  expect((await savedSheets()).map((s) => s.name)).toEqual(['Opp A']);
});

it('a ?sheet= link names a saved sheet by its id or key; an unknown or missing one names none', async () => {
  await db.settings.clear();
  await saveSheet({ event: 'Spring league R2', name: 'opp', at: 36, sides: [] });
  const list = await savedSheets();
  expect(sheetId(list[0].key)).toBe('10');
  expect(sheetFromParam(list, '10')?.event).toBe('Spring league R2');
  expect(sheetFromParam(list, 'prep:10')?.event).toBe('Spring league R2');
  expect(sheetFromParam(list, 'nope')).toBeUndefined();
  expect(sheetFromParam(list, null)).toBeUndefined();
});

// U14: an over-the-board opponent with a handful of games, from a PGN (invented games and players)
const otb = (white: string, black: string, result: string, date: string, moves: string) =>
  `[Event "Club"]\n[White "${white}"]\n[Black "${black}"]\n[Result "${result}"]\n[Date "${date}"]\n\n${moves} ${result}`;
const BERLIN = '1. e4 e5 2. Nf3 Nc6 3. Bb5 Nf6 4. O-O Nxe4';
const RE1 = `${BERLIN} 5. Re1 Nd6 6. Nxe5 Be7 7. Bf1 Nxe5 8. Rxe5 O-O`;
const D4 = `${BERLIN} 5. d4 Nd6 6. Bxc6 dxc6 7. dxe5 Nf5 8. Qxd8+ Kxd8`;
const NOW = Date.UTC(2026, 10, 30);

it('4 games, 2 of them as Black: both lines show, to ply 14, each marked as 1 game', () => {
  const pgn = [
    otb('Kim Vale', 'Opp One', '1-0', '2026.05.02', '1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 5. e3 O-O 6. Nf3 h6 7. Bh4 b6 8. cxd5'),
    otb('Opp Two', 'Kim Vale', '1/2-1/2', '2026.06.13', RE1),
    otb('Opp Three', 'Kim Vale', '0-1', '2026.09.20', '1. c4 e5 2. Nc3 Nf6 3. Nf3 Nc6 4. g3 d5 5. cxd5 Nxd5 6. Bg2 Nb6 7. O-O Be7 8. d3'),
    otb('Kim Vale', 'Opp Four', '0-1', '2026.10.11', '1. e4 c5 2. Nf3 e6 3. d4 cxd4 4. Nxd4 Nc6 5. Nc3 Qc7 6. Be3 a6 7. Qd2 Nf6'),
  ].join('\n\n');
  const rows = pgnGames(pgn, 'Kim Vale', NOW);
  expect(rows.map((r) => r.userColor)).toEqual(['white', 'black', 'black', 'white']);
  const sheet = prepRows(opponentBranches(rows, 'white', [], NOW, true));
  expect(sheet.map((r) => [movesText(r.sans, r.from), r.branches[0].games, r.depth])).toEqual([
    ['1. c4 e5 2. Nc3 Nf6 3. Nf3 Nc6 4. g3 d5 5. cxd5 Nxd5 6. Bg2 Nb6 7. O-O Be7', 1, 0],
    ['1. e4 e5 2. Nf3 Nc6 3. Bb5 Nf6 4. O-O Nxe4 5. Re1 Nd6 6. Nxe5 Be7 7. Bf1 Nxe5', 1, 0],
  ]);
  expect(prepRows(opponentBranches(rows, 'black', [], NOW, true)).map((r) => [r.sans.length, r.branches[0].score])).toEqual([[13, 0], [13, 1]]);
});

it('5 games of one opening and a lone 1.d4: 5.Re1 (2) and 5.d4 (3) split under 4...Nxe4, the score is exact', () => {
  const pgn = [
    otb('Opp A', 'Lee Moss', '0-1', '2026.11.01', RE1),
    otb('Opp B', 'Lee Moss', '1-0', '2026.10.01', RE1),
    otb('Opp C', 'Lee Moss', '0-1', '2026.06.01', D4),
    otb('Opp D', 'Lee Moss', '1/2-1/2', '2026.03.01', D4),
    otb('Opp E', 'Lee Moss', '1-0', '2025.12.01', D4),
    otb('Opp F', 'Lee Moss', '1/2-1/2', '2026.11.20', '1. d4 Nf6 2. c4 e6 3. Nc3 Bb4 4. Qc2 O-O 5. a3 Bxc3+ 6. Qxc3 b6 7. Bg5 Bb7 8. e3'),
  ].join('\n\n');
  const branches = opponentBranches(pgnGames(pgn, 'Lee Moss', NOW), 'white', [], NOW, true);
  const sheet = prepRows(branches).map((r) => [movesText(r.sans, r.from), r.branches[0].games, r.depth]);
  expect(sheet).toEqual([
    ['1. e4 e5 2. Nf3 Nc6 3. Bb5 Nf6 4. O-O Nxe4', 5, 0],
    ['5. Re1 Nd6 6. Nxe5 Be7 7. Bf1 Nxe5', 2, 1], // the newer games come first
    ['5. d4 Nd6 6. Bxc6 dxc6 7. dxe5 Nf5', 3, 1],
    ['1. d4 Nf6 2. c4 e6 3. Nc3 Bb4 4. Qc2 O-O 5. a3 Bxc3+ 6. Qxc3 b6 7. Bg5 Bb7', 1, 0],
  ]);
  // their score: 1 + 0 + 1 + 0.5 + 0 of 5, whatever the games' ages
  const e5 = branches.find((b) => b.san === 'e5')!;
  expect([e5.games, e5.share, e5.score]).toEqual([5, 1, 0.5]);
  expect(formatters('en').percent(e5.score)).toBe('50%');
});

it('a line some of the games left early starts a row with its own figures', () => {
  const pgn = [
    otb('Kim Vale', 'Opp One', '1-0', '2026.05.02', '1. Nf3 d5 2. d4 Nf6 3. c4 c6 4. Nc3 e6 5. e3'),
    otb('Kim Vale', 'Opp Two', '0-1', '2026.05.01', '1. Nf3 d5 2. d4 Nf6 3. c4 c6 4. Nc3'),
  ].join('\n\n');
  const rows = prepRows(opponentBranches(pgnGames(pgn, 'Kim Vale', NOW), 'black', [], NOW, true));
  expect(rows.map((r) => [movesText(r.sans, r.from), r.branches[0].games, r.branches[0].score, r.depth])).toEqual([
    ['1. Nf3 d5 2. d4 Nf6 3. c4 c6 4. Nc3', 2, 0.5, 0],
    ['4... e6 5. e3', 1, 1, 1],
  ]);
});

// r7-04: 60 online games, a third first move that is cut, but not what follows it
it('a line under a third first move carries the share of that move, not of a later one', () => {
  const games = [...Array.from({ length: 33 }, (_, i) => theirs(`e${i}`, 'white', '1-0', '1. e4 e5 2. Nf3 Nc6')),
    ...Array.from({ length: 18 }, (_, i) => theirs(`d${i}`, 'white', '1-0', '1. d4 d5 2. c4 e6')),
    ...Array.from({ length: 9 }, (_, i) => theirs(`n${i}`, 'white', '1-0', '1. Nf3 d5 2. g3 c6 3. Bg2'))];
  const rows = prepRows(opponentBranches(games, 'black', [], 0));
  expect(rows.map((r) => [movesText(r.sans, r.from), r.branches[0].games, r.branches[0].share])).toEqual([
    ['1. e4 e5 2. Nf3', 33, 0.55], ['1. d4 d5 2. c4', 18, 0.3], ['1. Nf3 d5 2. g3 c6 3. Bg2', 9, 0.15],
  ]);
});

// r7-05: the newest game reached the position by another move order
it('the main line runs in the order most of the games took', () => {
  const usual = ['1', '2', '3'].map((id) => theirs(id, 'white', '1-0', '1. d4 Nf6 2. c4 e6 3. Nc3 d5 4. Nf3', -DAY));
  const games = [theirs('new', 'white', '0-1', '1. c4 e6 2. Nc3 Nf6 3. d4 d5 4. Nf3'), ...usual, theirs('5', 'white', '1-0', '1. d4 Nf6 2. c4 e6 3. Nc3 d5 4. Bg5', -DAY)];
  const branches = opponentBranches(games, 'black', [], 0);
  expect(branches.find((b) => b.san === 'Nf3')).toMatchObject({ path: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'd5'], games: 4, share: 0.8, score: 0.75 });
  expect(prepRows(branches).map((r) => [movesText(r.sans, r.from), r.branches[0].games, r.depth])).toEqual([
    ['1. d4 Nf6 2. c4 e6 3. Nc3', 4, 0], ['3... d5 4. Nf3', 4, 1], ['3... d5 4. Bg5', 1, 1], ['1. c4 e6 2. Nc3 Nf6 3. d4', 1, 0],
  ]);
});

it('a repeated position and a game pasted twice count once; variants are left out', () => {
  const back = otb('Kim Vale', 'Opp', '1-0', '2026.05.02', '1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8 5. e4');
  const variant = (v: string) => back.replace('[Event', `[Variant "${v}"]\n[Event`);
  const rows = pgnGames([back, back, variant('Three-check'), variant('Chess960')].join('\n\n'), 'Kim Vale', NOW);
  expect(rows).toHaveLength(1);
  expect(pgnGames(variant('Standard'), 'Kim Vale', NOW)).toHaveLength(1);
  expect(opponentBranches(rows, 'black', [], NOW, true).map((b) => [b.san, b.path.length, b.games, b.share])).toEqual([['Nf3', 0, 1, 0.5], ['e4', 0, 1, 0.5], ['Ng1', 2, 1, 1]]);
});

it('a line from where it splits: "4... Nxe4 5. Re1" from ply 7', () => {
  expect(movesText(['Nxe4', 'Re1', 'Nd6'], 7)).toBe('4... Nxe4 5. Re1 Nd6');
  expect(movesText(['Re1', 'Nd6'], 8)).toBe('5. Re1 Nd6');
});

it("a saved sheet's date reads as the rest of the app writes it", () => {
  expect(formatters('en').day(new Date(2026, 10, 30).getTime())).toBe('30 Nov 2026');
});

it('V9: up to SMALL_SAMPLE games every move counts, even one played once; past it the online rule holds', () => {
  // their main reply 1...e5, and a third choice at move 2 played once
  const sample = (n: number) => Array.from({ length: n }, (_, i) =>
    theirs(`s${i}`, 'black', '1-0', i === 0 ? '1. e4 e5 2. Nf3 d6' : i % 2 ? '1. e4 e5 2. Nf3 Nc6' : '1. e4 e5 2. Nf3 Nf6'));
  expect(opponentBranches(sample(SMALL_SAMPLE), 'white', [], 0).map((b) => b.san)).toContain('d6');
  expect(opponentBranches(sample(SMALL_SAMPLE + 1), 'white', [], 0).map((b) => b.san)).not.toContain('d6');
});

it('V9: a position you reached in one game answers with the move you played, marked once; a repertoire line wins', () => {
  // you reached 1.e4 c5 once (2.Nf3) and 1.e4 e5 twice with different moves: only the first is "played once"
  const games = [myGame('x'), myGame('y')];
  const moves = [...mine('x', ['e4', 'c5', 'Nf3']), ...mine('y', ['e4', 'e5', 'Nc3']), ...mine('x', ['e4', 'e5', 'Bc4']).map((m) => ({ ...m, gameId: 'z' }))];
  const once = playedOnce([...games, myGame('z')], moves);
  const c5 = new Chess();
  c5.move('e4');
  c5.move('c5');
  expect(once.get(`white:${posKey(c5.fen())}`)).toBe('Nf3');
  expect([...once.values()]).not.toContain('Nc3');
  const branches = opponentBranches(opp, 'white', [], 0);
  expect(branches[0].you).toBeUndefined();
  expect(withAnswers(branches, 'white', [], once)[0].you).toEqual({ san: 'Nf3', once: true });
  // a repertoire with a line there is the answer, not the single game
  const lines = buildRepertoire([myGame('p'), myGame('q')], [...mine('p', ['e4', 'c5', 'c3']), ...mine('q', ['e4', 'c5', 'c3'])]);
  expect(withAnswers(branches, 'white', lines, once)[0].you).toEqual({ san: 'c3' });
});

it('V8: a saved sheet is answered from the repertoire as it is now, not as it was when it was saved', async () => {
  await db.settings.clear();
  const branches = opponentBranches(opp, 'white', [], 0); // built before any repertoire: no answers
  await saveSheet({ event: 'Club R4', name: 'opp', at: 5, sides: [{ you: 'white', branches }] });
  const [saved] = await savedSheets();
  expect(saved.sides[0].branches[0].you).toBeUndefined();
  const lines = buildRepertoire([myGame('x'), myGame('y')], [...mine('x', ['e4', 'c5', 'Nf3']), ...mine('y', ['e4', 'c5', 'Nf3'])]);
  expect(withAnswers(saved.sides[0].branches, 'white', lines)[0].you).toEqual({ san: 'Nf3' });
  // and an answer stored with an old sheet gives way to today's (here: none)
  expect(withAnswers(withAnswers(branches, 'white', lines), 'white', [])[0].you).toBeUndefined();
});

// your finished games as White, for the scores: x won, y drew, z lost, all through 1.e4 c5 2.Nf3
const finished = (id: string, result: GameRow['result']) => ({ ...myGame(id), result });
const scored = [finished('x', '1-0'), finished('y', '1/2-1/2'), finished('z', '0-1')];
const scoredMoves = [...mine('x', ['e4', 'c5', 'Nf3']), ...mine('y', ['e4', 'c5', 'Nf3']), ...mine('z', ['e4', 'c5', 'Nc3'])];

it('your score after 1.e4 c5 is 50% in 3 games; they score 60% with c5: no edge. Against a weaker move of theirs, one', () => {
  const mineAt = yourScores(scored, scoredMoves, 'white');
  const c5 = new Chess(); c5.move('e4'); c5.move('c5');
  expect(mineAt.get(posKey(c5.fen()))).toEqual({ games: 3, score: 0.5 });
  expect(yourScores(scored, scoredMoves, 'black').size).toBe(0); // your games as White only
  const branches = opponentBranches(opp, 'white', [], 0);
  expect(edges(branches, mineAt)).toEqual([]); // 50% < their 60%
  const weak = { ...branches[0], score: 0.25 };
  expect(edges([weak], mineAt)).toEqual([{ branch: weak, you: { games: 3, score: 0.5 } }]);
  expect(edges([weak], mineAt, 4)).toEqual([]); // too few games of yours
});

it('their openings by family, their points: from the moves, else the PGN Opening header', () => {
  const games = [
    theirs('a', 'black', '0-1', '[Opening "Sicilian Defense: Najdorf"]\n\n1. e4 c5 2. Nf3 d6'),
    theirs('b', 'black', '1-0', '[Opening "Sicilian Defense"]\n\n1. e4 c5'),
    theirs('c', 'black', '1/2-1/2', '1. d4 d5 2. c4 e6'),
    theirs('d', 'white', '1-0', '1. d4 d5'), // they had White
  ];
  expect(theirOpenings(games, 'white')).toEqual([
    { name: 'Sicilian Defense', games: 2, score: 0.5 },
    { name: "Queen's Gambit Declined", games: 1, score: 0.5 },
  ]);
});

it('your openings and theirs share a key: a Chess.com game (ECO only) and a Lichess one (Opening and ECO) are one family', () => {
  const chesscom = [theirs('a', 'black', '0-1', '[ECO "B20"]\n\n1. e4 c5'), theirs('b', 'black', '1-0', '[ECO "B22"]\n\n1. e4 c5 2. c3')];
  const lichess = [theirs('x', 'white', '1-0', '[Opening "Sicilian Defense: Najdorf Variation"]\n[ECO "B90"]\n\n1. e4 c5'),
    theirs('y', 'white', '0-1', '[Opening "Italian Game"]\n[ECO "C50"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4')];
  expect(theirOpenings(chesscom, 'white')).toEqual([{ name: 'Sicilian Defense', games: 2, score: 0.5 }]);
  const mine = yourOpenings(lichess, 'white');
  expect(mine.get('Sicilian Defense')).toEqual({ games: 1, score: 1 });
  expect(mine.get('Italian Game')).toEqual({ games: 1, score: 0 });
  expect(yourOpenings(lichess, 'black').size).toBe(0);
});

it('ECO families: the range ends, and no family for anything that is no code', () => {
  expect([ecoFamily('A00'), ecoFamily('A10'), ecoFamily('B19'), ecoFamily('B20'), ecoFamily('C60'), ecoFamily('D85'), ecoFamily('E99')])
    .toEqual(['Uncommon Opening', 'English Opening', 'Caro-Kann Defense', 'Sicilian Defense', 'Ruy Lopez', 'Grünfeld Defense', "King's Indian Defense"]);
  expect([ecoFamily('?'), ecoFamily('F00'), ecoFamily('B2')]).toEqual([undefined, undefined, undefined]);
});

it('the free board: every move of your games from a position, whose it was, your score after it', () => {
  const at = movesByPosition(scored, scoredMoves);
  expect(at.get(posKey(new Chess().fen()))).toEqual([{ san: 'e4', yours: true, games: 3, score: 0.5 }]);
  const c5 = new Chess(); c5.move('e4'); c5.move('c5');
  expect(at.get(posKey(c5.fen()))).toEqual([{ san: 'Nf3', yours: true, games: 2, score: 0.75 }, { san: 'Nc3', yours: true, games: 1, score: 0 }]);
  const e4 = new Chess(); e4.move('e4');
  expect(at.get(posKey(e4.fen()))![0]).toMatchObject({ san: 'c5', yours: false });
  // c5 as Black in a game of yours too: a row of its own, scored from your side
  const asBlack = movesByPosition([...scored, { ...finished('b', '0-1'), userColor: 'black' } as GameRow], [...scoredMoves, ...mine('b', ['e4', 'c5'])]);
  expect(asBlack.get(posKey(e4.fen()))).toEqual([{ san: 'c5', yours: false, games: 3, score: 0.5 }, { san: 'c5', yours: true, games: 1, score: 1 }]);
});

it('a position left by two different moves in one game shares itself between them; the same move twice counts once (239)', () => {
  const b = opponentBranches([theirs('r', 'white', '1-0', '1. Nf3 Nf6 2. Ng1 Ng8 3. e4 e5')], 'black', [], 0);
  const first = b.filter((x) => x.path.length === 0 || x.san === 'e4');
  expect(first.map((x) => [x.san, x.games, x.share]).sort()).toEqual([['Nf3', 1, 0.5], ['e4', 1, 0.5]]);
  const same = opponentBranches([theirs('r', 'white', '1-0', '1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6')], 'black', [], 0);
  expect(same.map((x) => [x.san, x.games, x.share]).sort()).toEqual([['Nf3', 1, 1], ['Ng1', 1, 1]]);
});
