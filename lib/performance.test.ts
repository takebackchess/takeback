import { describe, expect, it } from 'vitest';
import type { GameRow } from '@/lib/types';
import { performance, playedLike } from './performance';

const DAY = 864e5;
/** Game `i` (the higher, the newer) against `opp`: won, drawn or lost as White. */
const game = (i: number, opp: number | '?', result: GameRow['result'] = '1/2-1/2', more: Partial<GameRow> = {}): GameRow => ({
  id: `lichess:${i}`, source: 'lichess', white: 'me', black: 'them', userColor: 'white', result, speed: 'blitz', rating: 1000 + i,
  date: i * DAY, pgn: `[WhiteElo "1000"]\n[BlackElo "${opp}"]\n\n1. e4 *`, importedAt: 0, analysis: 'pending', ...more });
const games = (n: number, opp: number, result?: GameRow['result'], more?: Partial<GameRow>, from = 0) => Array.from({ length: n }, (_, i) => game(from + i, opp, result, more));

describe('performance', () => {
  it('is the opponents\' rating at an even score', () => expect(performance([{ opp: 1200, points: 1 }, { opp: 1200, points: 0 }])).toBe(1200));
  it('gives back the expected score: 3 of 4 against 1000 is 191 above', () =>
    expect(performance([1, 1, 1, 0].map((points) => ({ opp: 1000, points })))).toBe(1191));
  it('stays finite when all are won or all lost: half a point the other way', () => {
    const all = (points: number) => performance(Array.from({ length: 10 }, () => ({ opp: 1000, points })));
    expect(all(1)).toBe(1512); // 9.5 of 10
    expect(all(0)).toBe(488);
  });
});

describe('playedLike', () => {
  it('needs ten games', () => {
    expect(playedLike(games(9, 1100))).toBeUndefined();
    expect(playedLike(games(10, 1100))).toMatchObject({ source: 'lichess', speed: 'blitz', games: 10, like: 1100, own: 1009, before: [] });
  });
  it('uses the newest twenty, and gives each twenty before them, newest first', () => {
    expect(playedLike([...games(20, 900), ...games(20, 1000, undefined, undefined, 20), ...games(20, 1100, undefined, undefined, 40)].reverse()))
      .toMatchObject({ games: 20, like: 1100, own: 1059, before: [1000, 900] });
    expect(playedLike(games(39, 1000))?.before).toEqual([]); // an unfinished twenty is not compared
  });
  it('keeps to the site and speed played most lately', () => {
    const r = playedLike([...games(12, 1500, undefined, { source: 'chesscom' }), ...games(15, 1100), ...games(11, 1900, undefined, { speed: 'rapid' })]);
    expect(r).toMatchObject({ source: 'lichess', speed: 'blitz', games: 15, like: 1100 });
  });
  it('leaves out games without both ratings, unfinished games and files, whose site is unknown', () => {
    const ok = games(9, 1100);
    expect(playedLike([...ok, game(20, '?')])).toBeUndefined();
    expect(playedLike([...ok, game(20, 1100, '1-0', { rating: undefined })])).toBeUndefined();
    expect(playedLike([...ok, game(20, 1100, '*')])).toBeUndefined();
    expect(playedLike(games(10, 1100, undefined, { source: 'pgn' }))).toBeUndefined();
  });
  it('scores the black games from your side', () => {
    const black = games(10, 1100, '0-1', { userColor: 'black', pgn: '[WhiteElo "1100"]\n[BlackElo "1000"]\n\n1. e4 *' });
    expect(playedLike(black)!.like).toBeGreaterThan(1500);
  });
});
