import { describe, expect, it, vi } from 'vitest';
import { Chess } from 'chess.js';
import { buildRepertoire, posKey } from '@/lib/openings/repertoire';
import {
  Offline, answers, filterFor, gapsAt, mainSpeeds, playOutHref, prepEnds, prepTargets, ratingBuckets, userRating, walkGaps,
} from '@/lib/openings/gaps';
import type { ExplorerResult, GameRow, MoveRow } from '@/lib/types';

const game = (id: string, userColor: 'white' | 'black', extra: Partial<GameRow> = {}) =>
  ({ id, source: 'pgn', white: 'a', black: 'b', userColor, result: '*', date: 0, pgn: '', importedAt: 0, analysis: 'done', timeControl: '180+2' /* blitz: a position counts from two games */, ...extra }) as GameRow;
const rows = (gameId: string, sans: string[]): MoveRow[] => {
  const c = new Chess();
  return sans.map((san, i) => { const fen = c.fen(); const m = c.move(san); return { gameId, ply: i + 1, fen, san: m.san, uci: m.from + m.to }; });
};
const fenAfter = (...sans: string[]) => { const c = new Chess(); sans.forEach((s) => c.move(s)); return c.fen(); };
const mv = (san: string, games: number, white = games / 2, draws = 0) => ({ uci: '', san, games, white, draws, black: games - white - draws });
const res = (fen: string, total: number, moves: ReturnType<typeof mv>[]): ExplorerResult => ({ fen, total, moves, topGames: [] });

// Two games 1. e4 e5 2. Nf3 Nf6 and one 1. Nf3 Nc6 2. e4 e5 3. Bb5, all as White: the third reaches 1. e4 e5 2. Nf3 Nc6
// by transposition, so Nc6 there is met.
const GAMES = [game('a1', 'white'), game('a2', 'white'), game('b', 'white')];
const MOVES = [...rows('a1', ['e4', 'e5', 'Nf3', 'Nf6']), ...rows('a2', ['e4', 'e5', 'Nf3', 'Nf6']), ...rows('b', ['Nf3', 'Nc6', 'e4', 'e5', 'Bb5'])];
const LINES = buildRepertoire(GAMES, MOVES);
const T = fenAfter('e4', 'e5', 'Nf3');

describe('rating band', () => {
  it('takes the explorer buckets that meet your rating ± 200', () => {
    expect(ratingBuckets(2000)).toEqual([1800, 2000]);
    expect(ratingBuckets(1950)).toEqual([1600, 1800, 2000]);
    expect(ratingBuckets(800)).toEqual([0]);
    expect(ratingBuckets(2600)).toEqual([2200, 2500]);
  });
  it('rates you from your recent games, else your puzzle rating, else 2000', () => {
    const rated = [
      game('1', 'white', { date: 3, pgn: '[WhiteElo "1500"]\n[BlackElo "2500"]' }),
      game('2', 'black', { date: 2, pgn: '[WhiteElo "900"]\n[BlackElo "1600"]' }),
      game('3', 'white', { date: 1, pgn: '[WhiteElo "1700"]' }),
    ];
    expect(userRating(rated)).toBe(1600);
    expect(userRating([game('x', 'white')], { rating: 1400, n: 5 })).toBe(1400);
    expect(userRating([], { rating: 1400, n: 0 })).toBe(2000); // the level seed is not a rating
    expect(filterFor([]).ratings).toEqual([1800, 2000]);
  });
  it('picks your main speeds, Chess.com daily as correspondence', () => {
    const g = (speed: string, n: number) => Array.from({ length: n }, (_, i) => game(`${speed}${i}`, 'white', { speed }));
    expect(mainSpeeds([...g('blitz', 5), ...g('rapid', 2), ...g('bullet', 1), ...g('daily', 2)])).toEqual(['blitz', 'rapid', 'correspondence']);
    expect(mainSpeeds([])).toEqual(['blitz', 'rapid']);
  });
});

describe('targets', () => {
  it('are the positions after your prepared moves, with how often you reach them', () => {
    const { targets, faced } = prepTargets(GAMES, MOVES, LINES);
    expect(targets.map((t) => [t.path.join(' '), t.reach])).toEqual([['e4', 2 / 3], ['e4 e5 Nf3', 2 / 3]]);
    expect(faced.has(`white:${posKey(T)}:Nf6`)).toBe(true);
    expect(faced.has(`white:${posKey(fenAfter('e4', 'e5', 'Nf3', 'Nc6'))}`)).toBe(true);
  });
  it('a reply one of your files answers is no gap', () => {
    const after = fenAfter('e4', 'e5', 'Nf3', 'd6');
    const { targets, faced } = prepTargets(GAMES, MOVES, LINES, new Map([[`white:${posKey(after)}`, new Map([['d2d4', 'd4']])]]));
    const r = res(T, 100, [mv('d6', 50), mv('f5', 50)]);
    expect(gapsAt(targets.find((t) => posKey(t.fen) === posKey(T))!, r, faced).map((g) => g.san)).toEqual(['f5']);
  });
  it('as Black start before the first move', () => {
    const g = [game('k1', 'black'), game('k2', 'black')];
    const m = [...rows('k1', ['e4', 'c5', 'Nf3']), ...rows('k2', ['e4', 'c5', 'Nf3'])];
    const { targets } = prepTargets(g, m, buildRepertoire(g, m));
    expect(targets.map((t) => [t.color, t.path.length, t.reach])).toEqual([['black', 0, 1], ['black', 2, 1]]);
  });
});

describe('gaps', () => {
  const prep = prepTargets(GAMES, MOVES, LINES);
  const t = prep.targets.find((x) => x.fen === T)!;
  it('are replies played often enough that you never met, weighted by reach × share', () => {
    const r = res(T, 1000, [mv('Nc6', 600), mv('Nf6', 200), mv('d6', 100), mv('f5', 25), mv('d5', 40)]);
    const gaps = gapsAt(t, r, prep.faced);
    expect(gaps.map((g) => g.san)).toEqual(['d6', 'd5']); // Nf6 met, Nc6 met by transposition, f5 under 3%
    expect(gaps[0].weight).toBeCloseTo((2 / 3) * 0.1);
    expect(gaps[0].inN).toBe(15);
    expect(gaps[0].after).toBe(fenAfter('e4', 'e5', 'Nf3', 'd6'));
  });
  it('need enough games in the database', () => {
    expect(gapsAt(t, res(T, 100, [mv('d6', 10)]), prep.faced)).toEqual([]);
    expect(gapsAt(t, res(T, 0, []), prep.faced)).toEqual([]);
  });
  it('answers: your most played and best-scoring move', () => {
    const r = res(T, 1000, [mv('Nc3', 500, 250, 100), mv('d4', 300, 200, 50), mv('h4', 10, 10)]);
    expect(answers(r, 'white')).toEqual({ most: { san: 'Nc3', games: 500, score: 0.6 }, best: { san: 'd4', games: 300, score: 0.75 } });
    expect(answers(r, 'black').best?.san).toBe('Nc3');
    expect(answers(res(T, 0, []), 'white')).toEqual({});
  });
});

describe('walk', () => {
  const prep = prepTargets(GAMES, MOVES, LINES);
  const data = new Map<string, ExplorerResult>([
    [posKey(fenAfter('e4')), res('', 1000, [mv('e5', 500), mv('c5', 300), mv('e6', 200)])],
    [posKey(T), res('', 1000, [mv('Nc6', 900), mv('d6', 100)])],
  ]);
  const answer = (fen: string) => data.get(posKey(fen)) ?? res(fen, 100, [mv('Nc3', 100)]);
  it('finds gaps across targets, biggest first, with your answers', async () => {
    const fetch = vi.fn(async (fen: string) => answer(fen));
    const w = await walkGaps(prep, { cached: async () => undefined, fetch });
    expect(w.gaps.map((g) => g.san)).toEqual(['c5', 'e6', 'd6']);
    expect(w.gaps[0].answers?.most?.san).toBe('Nc3');
    expect([w.checked, w.of, w.more, w.error]).toEqual([2, 2, false, undefined]);
    expect(fetch).toHaveBeenCalledTimes(5);
  });
  it('counts only network lookups against the budget', async () => {
    const fetch = vi.fn(async (fen: string) => answer(fen));
    const w = await walkGaps(prep, { cached: async (fen) => (posKey(fen) === posKey(T) ? answer(fen) : undefined), fetch }, 1);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect([w.checked, w.more]).toEqual([2, true]);
    expect(w.gaps.every((g) => !g.answers)).toBe(true);
  });
  it('stops cleanly on an error or offline, keeping what it found', async () => {
    let n = 0;
    const failing = vi.fn(async (fen: string) => { if (n++) throw new Error('down'); return answer(fen); });
    const w = await walkGaps(prep, { cached: async () => undefined, fetch: failing });
    expect(failing).toHaveBeenCalledTimes(2);
    expect(w.gaps.map((g) => g.san)).toEqual(['c5', 'e6']);
    expect([w.checked, w.more, (w.error as Error).message]).toEqual([1, true, 'down']);
    const off = vi.fn(async (fen: string) => answer(fen));
    const o = await walkGaps(prep, { cached: async () => undefined, fetch: off }, 40, () => false);
    expect(off).not.toHaveBeenCalled();
    expect(o.error).toBeInstanceOf(Offline);
  });
});

describe('where prep ends', () => {
  it('is the last move of each line no other line follows', () => {
    expect(prepEnds(LINES).map((e) => [e.path.join(' '), e.fen])).toEqual([['e4 e5 Nf3', T]]);
  });
  it('links to the play-out from that position and side', () => {
    const u = new URL(playOutHref(T, 'white'), 'http://x');
    expect([u.pathname, u.searchParams.get('fen'), u.searchParams.get('side')]).toEqual(['/puzzles/playout', T, 'w']);
  });
});
