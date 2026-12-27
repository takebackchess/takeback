import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Chess } from 'chess.js';
import { winPct } from '@/lib/analysis/classify';
import { db } from '@/lib/db';
import { setFlag } from '@/lib/settings';
import type { Line } from './candidates';
import { deepExercises, deepProgress, gradeDeep, loadDeep, MAX_SEARCHES, numbered, parseMain, parseSide, worth } from './deep';
import type { AttemptRow, GameRow, MoveRow } from '@/lib/types';

vi.mock('@/lib/puzzles/refute', () => ({ topMoves: vi.fn() }));

// Italian game, White's 9th move (ply 17). The lines are made up: the engine below is a mock.
const FEN = 'r1bq1rk1/1pp2pp1/p1np1n1p/2b1p3/P1B1P3/2PP1N2/1P3PPP/RNBQR1K1 w - - 0 9';
const fenOf = (...ucis: string[]) => { const c = new Chess(FEN); for (const u of ucis) c.move({ from: u.slice(0, 2), to: u.slice(2, 4) }); return c.fen(); };
const lines = (...xs: [string, number][]): Line[] => xs.map(([uci, cp]) => ({ uci, score: { cp } }));
const TREE = new Map<string, Line[]>([
  [fenOf(), lines(['b2b4', 300], ['h2h3', 40])],
  [fenOf('b2b4'), lines(['c5a7', 300], ['c5b6', 320], ['c5b4', 450], ['a8b8', 500])],
  [fenOf('b2b4', 'c5a7'), lines(['b4b5', 300], ['a4a5', 290], ['h2h3', 100])],
  [fenOf('b2b4', 'c5b6'), lines(['a4a5', 320], ['h2h3', 50])],
  [fenOf('b2b4', 'c5b4'), lines(['c3b4', 450])],
  [fenOf('b2b4', 'c5a7', 'b4b5'), lines(['a6b5', 300], ['c6e7', 350], ['c6a5', 400])],
  [fenOf('b2b4', 'c5a7', 'b4b5', 'a6b5'), lines(['a4b5', 300], ['c4b5', 100])],
  [fenOf('g2g3'), lines(['c8e6', 0])], // after a first move outside the top lines: what it cost
]);
const engine = () => vi.fn(async (fen: string) => TREE.get(fen));
const EX = { fen: FEN, bestLine: ['b4', 'Ba7', 'b5', 'axb5', 'axb5'], maxPoints: 11 };
const ucis = (p: ReturnType<typeof parseMain>) => ('ucis' in p ? p.ucis : []);

describe('parseMain', () => {
  it('reads SAN or UCI with or without move numbers', () => {
    expect(parseMain(FEN, '1. b4 Ba7 2.b5 axb5 3. axb5')).toEqual({ ucis: ['b2b4', 'c5a7', 'b4b5', 'a6b5', 'a4b5'] });
    expect(parseMain(FEN, 'b2b4 c5a7')).toEqual({ ucis: ['b2b4', 'c5a7'] });
  });
  it('names the first move that is not legal, and an empty line', () => {
    expect(parseMain(FEN, '1. b4 Ka8 2. b5')).toEqual({ error: 'illegal', token: 'Ka8' });
    expect(parseMain(FEN, '  ')).toEqual({ error: 'empty' });
  });
});

describe('parseSide', () => {
  const main = ['b2b4', 'c5a7', 'b4b5'];
  it('starts from the opponent\'s first reply to your first move', () => {
    expect(parseSide(FEN, main, '1... Bb6 2. a5')).toEqual({ ucis: ['c5b6', 'a4a5'] });
    expect(parseSide(FEN, main, '1. Bb6 2. a5')).toEqual({ ucis: ['c5b6', 'a4a5'] }); // one dot is read as the reply
    expect(parseSide(FEN, main, '1. ... Bb6 2. a5')).toEqual({ ucis: ['c5b6', 'a4a5'] });
    expect(parseSide(FEN, main, 'Bb6 a5')).toEqual({ ucis: ['c5b6', 'a4a5'] });
    expect(parseSide(FEN, main, '1. b4 Bb6 2. a5')).toEqual({ ucis: ['c5b6', 'a4a5'] }); // your first move repeated
  });
  it('rejects a line that starts at another move, or with no main line', () => {
    expect(parseSide(FEN, main, '2... axb5 3. axb5')).toEqual({ error: 'start' });
    expect(parseSide(FEN, [], '1... Bb6')).toEqual({ error: 'noMain' });
    expect(parseSide(FEN, main, '1... Bb6 2. Ke2')).toEqual({ error: 'illegal', token: 'Ke2' });
  });
  it('counts Black\'s first move as 1... and White\'s reply as 2.', () => {
    const black = fenOf('h2h3');
    expect(parseSide(black, ['c8e6'], '2. Bxe6 fxe6')).toEqual({ ucis: ['c4e6', 'f7e6'] });
    expect(parseSide(black, ['c8e6'], '1... Be6 2. Bxe6 fxe6')).toEqual({ ucis: ['c4e6', 'f7e6'] });
    expect(parseSide(black, ['c8e6'], '3. Bxe6')).toEqual({ error: 'start' });
  });
});

describe('numbered', () => {
  it('numbers from move 1, from either side, and stops at an illegal move', () => {
    expect(numbered(FEN, ['b2b4', 'Ba7', 'b5'])).toBe('1. b4 Ba7 2. b5');
    expect(numbered(FEN, ['b2b4', 'c5a7', 'b4b5'], 1)).toBe('1... Ba7 2. b5');
    expect(numbered(fenOf('h2h3'), ['c8e6', 'c4e6'])).toBe('1... Be6 2. Bxe6');
    expect(numbered(FEN, ['b2b4', 'Ka8', 'b5'])).toBe('1. b4');
    // a game's position keeps the game's move numbers
    const at33 = '8/8/8/8/8/k7/1r6/K1R5 b - - 0 33';
    expect(numbered(at33, ['b2b1', 'a1b1'], 0, true)).toBe('33... Rb1+ 34. Kxb1');
  });
});

describe('worth', () => {
  it('is 3 for the first move, 2 for each of up to 3 replies and 2 for a third move in a five-ply line', () => {
    expect(worth(FEN, 'b2b4', 5)).toBe(11);
    expect(worth(FEN, 'b2b4', 4)).toBe(9);
    // Bxf7+ with the queen guarding f7: only Kh8 and Kf8
    expect(worth('6k1/5ppp/8/8/2B5/5Q2/8/6K1 w - - 0 1', 'c4f7', 3)).toBe(3 + 2 * 2);
    expect(worth('7k/Q7/6K1/8/8/8/8/8 w - - 0 1', 'a7a8', 3)).toBe(0); // mate: no reply
  });
});

describe('gradeDeep', () => {
  it('gives full marks for the main line and the two other top defences, within the search cap', async () => {
    const top = engine();
    const progress = vi.fn();
    const main = ucis(parseMain(FEN, '1. b4 Ba7 2. b5 axb5 3. axb5'));
    const sides = [ucis(parseSide(FEN, main, '1... Bb6 2. a5')), ucis(parseSide(FEN, main, '1... Bxb4 2. cxb4'))];
    const r = await gradeDeep(EX, main, sides, top, progress);
    expect(r).toMatchObject({ points: 11, main: { points: 7 }, sides: [{ points: 2 }, { points: 2 }], first: 'b2b4' });
    expect(r?.main.stop).toBeUndefined();
    expect(r?.answers).toEqual([{ defence: 'c5a7', answer: 'b4b5' }, { defence: 'c5b6', answer: 'a4a5' }, { defence: 'c5b4', answer: 'c3b4' }]);
    expect(top).toHaveBeenCalledTimes(5); // the printed line itself needs no more searches
    expect(progress).toHaveBeenNthCalledWith(1, 1, 5);
    expect(progress).toHaveBeenLastCalledWith(5, 5);
  });
  it('never marks down the line it prints as the engine\'s own, whatever a later search prefers', async () => {
    const e = engine(), sour = vi.fn(async (fen: string) => { const l = await e(fen), rest = l?.filter((x) => !['b4b5', 'a4b5', 'c5a7', 'a6b5'].includes(x.uci)); return fen === FEN ? l : rest?.length ? rest : [{ uci: 'h2h3', score: { cp: 0 }, pv: ['h2h3'] }]; });
    const r = await gradeDeep(EX, ucis(parseMain(FEN, EX.bestLine.slice(0, 5).join(' '))), [], sour);
    expect(r?.main).toEqual({ points: 7 });
  });
  it('accepts a move within a few win % of the best', async () => {
    const r = await gradeDeep(EX, ucis(parseMain(FEN, '1. b4 Ba7 2. a5')), [], engine());
    expect(r?.main).toEqual({ points: 5 });
  });
  it('stops a line at a weak move and names the engine\'s', async () => {
    const r = await gradeDeep(EX, ucis(parseMain(FEN, '1. b4 Ba7 2. h3')), [ucis(parseSide(FEN, ['b2b4'], '1... Bb6 2. h3'))], engine());
    const lost = (best: number, mine: number) => winPct({ cp: best }) - winPct({ cp: mine });
    expect(r?.main).toEqual({ points: 3, stop: { ply: 2, why: 'move', better: 'b4b5', cost: lost(300, 100) } });
    expect(r?.sides).toEqual([{ points: 0, stop: { ply: 2, why: 'move', better: 'a4a5', cost: lost(320, 50) } }]);
  });
  it('gives nothing for a defence outside the top three, one written twice, or one left unanswered', async () => {
    const main = ucis(parseMain(FEN, '1. b4 Ba7 2. b5'));
    const sides = ['1... Rb8 2. h3', '1... Ba7 2. a5', '1... Bb6'].map((s) => ucis(parseSide(FEN, main, s)));
    const r = await gradeDeep(EX, main, sides, engine());
    expect(r?.sides).toEqual([{ points: 0, stop: { ply: 1, why: 'defence' } }, { points: 0, stop: { ply: 1, why: 'dup' } }, { points: 0, stop: { ply: 1, why: 'short' } }]);
    expect(r?.points).toBe(5);
  });
  it('a defence the main line only names can still be answered in a side line', async () => {
    const main = ucis(parseMain(FEN, '1. b4 Ba7'));
    const r = await gradeDeep(EX, main, [ucis(parseSide(FEN, main, '1... Ba7 2. b5'))], engine());
    expect(r).toMatchObject({ points: 5, main: { points: 3 }, sides: [{ points: 2 }] });
  });
  it('checks the opponent\'s second move in the main line against its top replies', async () => {
    const r = await gradeDeep(EX, ucis(parseMain(FEN, '1. b4 Ba7 2. b5 Bd7 3. bxa6')), [], engine());
    expect(r?.main).toEqual({ points: 5, stop: { ply: 3, why: 'defence' } });
  });
  it('a wrong first move earns nothing, and the tree follows the engine\'s move', async () => {
    const main = ucis(parseMain(FEN, '1. h3 Ba7'));
    const r = await gradeDeep(EX, main, [ucis(parseSide(FEN, main, '1... Bb6 2. a5'))], engine());
    expect(r).toMatchObject({ points: 0, main: { points: 0, stop: { ply: 0, why: 'move', better: 'b2b4' } }, sides: [{ points: 0, stop: { why: 'first' } }], first: 'b2b4' });
    expect(r?.main.stop?.cost).toBe(winPct({ cp: 300 }) - winPct({ cp: 40 })); // from the top lines
  });
  it('a first move outside the top lines is searched once for its cost; none if that search fails', async () => {
    const top = engine();
    const r = await gradeDeep(EX, ['g2g3'], [], top);
    expect(r?.main.stop).toEqual({ ply: 0, why: 'move', better: 'b2b4', cost: winPct({ cp: 300 }) - winPct({ cp: 0 }) });
    expect(top).toHaveBeenCalledWith(fenOf('g2g3'));
    const r2 = await gradeDeep(EX, ['g2g4'], [], engine());
    expect(r2?.main.stop).toEqual({ ply: 0, why: 'move', better: 'b2b4' }); // still graded, the cost unknown
  });
  it('a good move the search leaves out is looked at, and only where one can be good (292)', async () => {
    const e = engine(), at = fenOf('b2b4', 'c5a7');
    const four = lines(['b4b5', 300], ['a4a5', 299], ['d1b3', 298], ['c1e3', 297]);
    const top = vi.fn(async (fen: string) => (fen === at ? four : fen === fenOf('b2b4', 'c5a7', 'h2h3') ? lines(['a6b5', 296]) : e(fen)));
    const r = await gradeDeep(EX, ucis(parseMain(FEN, '1. b4 Ba7 2. h3')), [], top);
    expect(r?.main).toEqual({ points: 5 });
    const apart = vi.fn(async (fen: string) => (fen === at ? lines(['b4b5', 300], ['a4a5', 0]) : e(fen)));
    const r2 = await gradeDeep(EX, ucis(parseMain(FEN, '1. b4 Ba7 2. h3')), [], apart);
    expect(r2?.main.stop).toMatchObject({ ply: 2, why: 'move', better: 'b4b5' });
    expect(apart).not.toHaveBeenCalledWith(fenOf('b2b4', 'c5a7', 'h2h3'));
  });
  it('the reply in the line it prints counts as a best defence, whatever the search prefers (291)', async () => {
    const e = engine(), top = async (fen: string) => (fen === fenOf('b2b4') ? (await e(fen))!.filter((l) => l.uci !== 'c5a7') : e(fen));
    const r = await gradeDeep(EX, ucis(parseMain(FEN, '1. b4 Ba7 2. a5')), [], top);
    expect(r?.main).toEqual({ points: 5 });
    expect(r?.answers[0].defence).toBe('c5a7');
  });
  it('is undefined when a search fails, and never runs more than the cap', async () => {
    const failing = vi.fn(async (fen: string) => (fen === fenOf('b2b4', 'c5b6') ? undefined : TREE.get(fen)));
    expect(await gradeDeep(EX, ['b2b4'], [], failing)).toBeUndefined();
    const wide = vi.fn(async () => lines(['b2b4', 0], ['c5a7', 0], ['b4b5', 0], ['a6b5', 0], ['a4b5', 0], ['c5b6', 0], ['c5b4', 0]));
    await gradeDeep(EX, ucis(parseMain(FEN, '1. b4 Ba7 2. b5 axb5 3. axb5')), [], wide);
    expect(wide.mock.calls.length).toBeLessThanOrEqual(MAX_SEARCHES);
  });
});

const game = (id: string, extra: Partial<GameRow> = {}): GameRow => ({
  id, source: 'pgn', white: 'a', black: 'b', userColor: 'white', result: '*', speed: 'blitz', date: 1, pgn: '', importedAt: 0, analysis: 'done', critical: [], ...extra,
});
const row = (gameId: string, over: Partial<MoveRow> = {}): MoveRow => ({ gameId, ply: 17, fen: FEN, san: 'h3', uci: 'h2h3', score: { cp: 0 },
  bestUci: 'b2b4', bestLine: ['b4', 'Ba7', 'b5', 'axb5', 'axb5'], winBefore: 80, winAfter: 50, cls: 'missedWin', gap: 30, ...over });
const crit = (gameId: string) => [{ id: `${gameId}:17`, gameId, ply: 17, fen: FEN, bestUci: 'b2b4', gap: 20, found: false, date: 1 }];

describe('deepExercises', () => {
  it('takes critical moments and missed wins with a line of 3+ plies, long lines and misses first', () => {
    const games = [game('crit', { critical: crit('crit'), date: 5 }), game('win', { date: 4 }), game('short', { date: 9 }),
      game('found', { date: 8, critical: crit('found') }), game('blunder', { date: 3 }), game('plain', { date: 9 }), game('black', { userColor: 'black' })];
    const moves = [row('crit', { cls: 'mistake' }), row('win'), row('short', { bestLine: ['b4', 'Ba7', 'b5'] }), row('found', { uci: 'b2b4', san: 'b4', cls: 'best' }),
      row('blunder', { cls: 'blunder', gap: 20 }), row('plain', { cls: 'blunder', gap: 5 }), row('black'), row('win', { ply: 18, fen: fenOf('h2h3'), bestUci: 'c8e6', bestLine: ['Be6', 'Bxe6', 'fxe6'] })];
    const list = deepExercises(games, moves, new Set(['skip:17']));
    expect(list.map((x) => x.id)).toEqual(['crit:17', 'win:17', 'blunder:17', 'found:17', 'short:17']);
    expect(list[0]).toMatchObject({ played: 'h3', found: false, maxPoints: 11, userColor: 'white' });
    expect(list.at(-1)?.maxPoints).toBe(9);
    expect(list.find((x) => x.id === 'found:17')?.cost).toBe(0); // the engine's best move, though its evals differ by 30
    expect(deepExercises(games, moves, new Set(['crit:17'])).map((x) => x.id)).not.toContain('crit:17');
  });
  it('works out critical moments for games saved before they existed', () => {
    const moves = [row('old', { cls: 'mistake', winBefore: 50, gap: 20 })];
    expect(deepExercises([game('old', { critical: undefined })], moves).map((x) => x.id)).toEqual(['old:17']);
  });
});

describe('loadDeep', () => {
  beforeEach(async () => {
    await Promise.all([db.games, db.moves, db.settings, db.puzzleAttempts].map((t) => t.clear()));
  });
  it('skips held-back games, speeds out of stats and exercises done in the last 30 days', async () => {
    const now = 100 * 864e5;
    await db.games.bulkPut([game('g'), game('old'), game('bullet', { speed: 'bullet' }) /* out of stats by default */,
      game('held', { importedAt: Date.now() + 1000 }), game('pending', { analysis: 'pending' })]);
    await db.moves.bulkPut(['g', 'old', 'bullet', 'held', 'pending'].map((id) => row(id)));
    await setFlag('selfReview', true);
    await db.puzzleAttempts.bulkAdd([
      { puzzleId: 'g:17', mode: 'deep', solved: true, points: 2, maxPoints: 11, timeMs: 1, at: now - 864e5 },
      { puzzleId: 'old:17', mode: 'deep', solved: true, points: 9, maxPoints: 11, timeMs: 1, at: now - 40 * 864e5 },
      { puzzleId: 'old:17', mode: 'threat', solved: true, timeMs: 1, at: now - 864e5 },
    ]);
    const { list, attempts } = await loadDeep(now);
    expect(list.map((c) => c.id)).toEqual(['old:17']);
    expect(attempts).toHaveLength(2);
  });
});

describe('deepProgress', () => {
  it('shares the points of the last 30 days against before, and logs the last 10', () => {
    const now = 100 * 864e5;
    const a = (points: number, daysAgo: number, mode: AttemptRow['mode'] = 'deep'): AttemptRow =>
      ({ puzzleId: 'x', mode, solved: false, points, maxPoints: 10, timeMs: 1, at: now - daysAgo * 864e5 });
    const xs = [a(5, 1), a(10, 2), a(2, 40), a(9, 1, 'positional'), ...Array.from({ length: 10 }, (_, i) => a(0, 50 + i))];
    const p = deepProgress(xs, now);
    expect(p.recent).toEqual({ n: 2, pct: 0.75 });
    expect(p.before).toEqual({ n: 11, pct: 2 / 110 });
    expect(p.log).toHaveLength(10);
    expect(p.log[0].points).toBe(5);
    expect(deepProgress([], now).recent).toEqual({ n: 0, pct: 0 });
  });
});

describe('parseSide with a reply written like your first move', () => {
  it('"1... Rxd8" after your 1. Rxd8 is their recapture, not your move repeated', () => {
    const fen = '3r1rk1/5ppp/8/8/8/8/5PPP/3RR1K1 w - - 0 1';
    expect(parseSide(fen, ['d1d8'], '1... Rxd8 2. Re8')).toEqual({ ucis: ['f8d8', 'e1e8'] });
    expect(parseSide(fen, ['d1d8'], '1. Rxd8 Rxd8 2. Re8')).toEqual({ ucis: ['f8d8', 'e1e8'] }); // the repeat is still allowed
  });
});
