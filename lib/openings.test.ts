import { expect, it } from 'vitest';
import { byPointsLost, openingName, openingStats, OPENING_PLIES } from './openings';
import type { OpeningRow } from './openings';
import { GUIDES } from './openings/guides';
import type { GameRow, MoveRow } from './types';

const game = (id: string, userColor: 'white' | 'black', result: GameRow['result'], opening?: string): GameRow => ({
  id, source: 'pgn', white: 'a', black: 'b', userColor, result, date: 0, importedAt: 0, analysis: 'done',
  pgn: opening ? `[Event "x"]\n[ECO "B90"]\n[Opening "${opening}"]\n\n1. e4 c5 *` : '1. e4 c5 2. Nf3 d6 *',
});
const move = (gameId: string, ply: number, cls?: MoveRow['cls'], cp?: number): MoveRow =>
  ({ gameId, ply, fen: ply % 2 ? '- w' : '- b', san: ['e4', 'c5', 'Nf3', 'd6'][ply - 1] ?? 'a3', uci: '', cls, score: cp === undefined ? undefined : { cp } });

it('names an opening the moves leave open from the header, else its code, else the first moves', () => {
  expect(openingName('[Opening "Sicilian Defense: Najdorf Variation"]', [])).toBe('Sicilian Defense');
  expect(openingName('[ECO "C50"]', [])).toBe('Italian Game');
  expect(openingName('[ECO "C44"]\n\n1. e4 e5 2. Nf3 Nc6 3. h3 *', [])).toBe("King's Knight Opening");
  expect(openingName('1. a3 e5 2. h3 d5 3. a4', ['a3', 'e5', 'h3', 'd5', 'a4'])).toBe('1. a3 e5 2. h3 d5');
  expect(openingName('[Opening "Grob Opening"]\n\n1. g4 d5 *', [])).toBe('Grob Opening');
});

it('names it by the moves played, whatever the label says and in whatever order they came', () => {
  const name = (moves: string, tags = '') => openingName(`${tags}\n\n${moves} *`, []);
  // four Caro-Kanns, one opening
  for (const tags of ['', '[ECO "B12"]', '[ECO "B13"]', '[Opening "Caro-Kann Defense: Advance Variation"]']) expect(name('1. e4 c6 2. d4 d5', tags)).toBe('Caro-Kann Defense');
  expect(name('1. e4 e5 2. Nf3 Nc6 3. d4 exd4 4. Nxd4', '[ECO "B12"]')).toBe('Scotch Game');
  // no label: three openings that share their first four moves
  expect(['Bc4 Bc5', 'd4 exd4', 'Bb5 a6'].map((x) => name(`1. e4 e5 2. Nf3 Nc6 3. ${x}`))).toEqual(['Italian Game', 'Scotch Game', 'Ruy Lopez']);
  // move orders that meet
  expect([name('1. d4 e6 2. e4 d5'), name('1. c4 e6 2. d4 d5'), name('1. d4 Nf6 2. c4 g6 3. Nc3 d5'), name('1. Nf3 Nc6 2. e4 e5 3. Bc4')])
    .toEqual(['French Defense', "Queen's Gambit Declined", 'Grünfeld Defense', 'Italian Game']);
  // clocks, comments, variations and signs are no moves
  expect(name('1. e4 {[%clk 0:10:00] best} 1... c5!? (1... e5 2. Nf3 (2. f4 exf4) 2... Nc6) 2. Nf3 $1 d6')).toBe('Sicilian Defense');
  expect(openingName('[FEN "8/8/8/8/8/8/4P3/K6k w - - 0 1"]\n\n1. e4 c5 *', [])).toBe('?');
});

it('names every family with a guide as the guide does, along its whole line', () => {
  for (const g of GUIDES) expect(g.families, g.id).toContain(openingName(g.line.join(' '), []));
});

it('groups by opening and colour, scores games, counts your opening slips and the eval after move 12', () => {
  const games = [
    game('g1', 'white', '1-0', 'Sicilian Defense: Najdorf Variation'),
    game('g2', 'white', '0-1', 'Sicilian Defense: Dragon Variation'),
    game('g3', 'black', '1/2-1/2', 'Sicilian Defense'),
    game('g4', 'white', '*', 'Sicilian Defense'),
  ];
  const moves = [
    move('g1', 3, 'mistake'), move('g1', 4, 'blunder'), move('g1', OPENING_PLIES, undefined, -300), move('g1', 30, 'blunder'),
    move('g2', 1, 'inaccuracy'), move('g2', OPENING_PLIES, undefined, -300),
    move('g3', 2, 'good'),
  ];
  const rows = openingStats(games, moves);
  expect(rows.map((r) => [r.name, r.color, r.games])).toEqual([['Sicilian Defense', 'white', 2], ['Sicilian Defense', 'black', 1]]);
  const w = rows[0];
  expect(w.score).toBe(0.5);
  expect(w.slips).toBe(1); // ply 3 and ply 1 are White's; ply 4 is Black's and ply 30 is past the opening
  expect(w.after).toBeLessThan(40);
  expect(w.first).toEqual({ gameId: 'g1', ply: 3 });
  expect(w.needsWork).toBe(false); // too few games to say so
  const five = Array.from({ length: 5 }, (_, i) => `w${i}`);
  expect(openingStats(five.map((id) => game(id, 'white', '0-1', 'Sicilian Defense')), five.map((id) => move(id, 3, 'mistake')))[0].needsWork).toBe(true);
  expect(rows[1]).toMatchObject({ score: 0.5, slips: 0, after: undefined, needsWork: false });
});

it('puts the opening that cost the most points first, one from too few games last', () => {
  const row = (name: string, games: number, score: number): OpeningRow => ({ name, color: 'white', games, score, slips: 0, needsWork: name === 'often' });
  // lost: 8.6, 9, 4 of 4 games, 2
  expect(byPointsLost([row('often', 19, 0.55), row('few', 4, 0), row('never won', 9, 0), row('fine', 9, 0.78)]).map((r) => r.name))
    .toEqual(['never won', 'often', 'fine', 'few']);
});
