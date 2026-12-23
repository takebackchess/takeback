import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/lib/db';
import { setFlag } from '@/lib/settings';
import { trainingStarts } from '@/lib/skills';
import { creditFor, gradePositional, loadPositional, moverCp, positionalCandidates, positionalProgress, quietBest } from './positional';
import type { AttemptRow, GameRow, MistakeRow, MoveRow } from '@/lib/types';

vi.mock('@/lib/puzzles/refute', () => ({ gradeLines: vi.fn(), topMoves: vi.fn() }));

// Italian game after 1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.c3 Nf6 5.d3 d6 6.O-O O-O 7.Re1 a6 8.a4 h6: White's 9th move (ply 17)
const FEN = 'r1bq1rk1/1pp2pp1/p1np1n1p/2b1p3/P1B1P3/2PP1N2/1P3PPP/RNBQR1K1 w - - 0 9';
const BLACK_FEN = FEN.replace(' w ', ' b ');

const game = (id: string, extra: Partial<GameRow> = {}): GameRow => ({
  id, source: 'pgn', white: 'a', black: 'b', userColor: 'white', result: '*', speed: 'blitz', date: 1, pgn: '', importedAt: 0, analysis: 'done', ...extra,
});
const row = (gameId: string, over: Partial<MoveRow> = {}): MoveRow => ({ gameId, ply: 17, fen: FEN, san: 'b4', uci: 'b2b4', score: { cp: -40 },
  bestUci: 'b1d2', bestLine: ['Nbd2', 'Ba7', 'h3'], winBefore: 55, winAfter: 45, cls: 'inaccuracy', ...over });

describe('quietBest', () => {
  it('needs a two-ply line with no capture, check or promotion in the best move and no capture in the reply', () => {
    expect(quietBest(row('g'))).toBe(true);
    expect(quietBest(row('g', { bestLine: ['Bxf7+', 'Kxf7'] }))).toBe(false);
    expect(quietBest(row('g', { bestLine: ['Qh5+', 'Kh8'] }))).toBe(false);
    expect(quietBest(row('g', { bestLine: ['e8=Q', 'Kh7'] }))).toBe(false);
    expect(quietBest(row('g', { bestLine: ['Nbd2', 'Bxf2+'] }))).toBe(false);
    expect(quietBest(row('g', { bestLine: ['Nbd2', 'Qe7+'] }))).toBe(true); // a check in reply isn't a capture
    expect(quietBest(row('g', { bestLine: ['Nbd2'] }))).toBe(false);
    expect(quietBest(row('g', { bestUci: undefined }))).toBe(false);
  });
});

describe('positionalCandidates', () => {
  it('takes your quiet-best inaccuracies and mistakes in open middlegames, newest first', () => {
    const got = positionalCandidates([game('g'), game('h', { date: 5 })], [row('g'), row('h', { ply: 19 })]);
    expect(got.map((c) => c.id)).toEqual(['h:19', 'g:17']);
    expect(got[1]).toMatchObject({ gameId: 'g', ply: 17, fen: FEN, userColor: 'white', played: 'b4', playedScore: { cp: -40 }, bestSan: 'Nbd2' });
  });
  it('skips the opening, decided games, small and big drops, the best move, the other side and tactics', () => {
    const skip = (over: Partial<MoveRow>, g = game('g')) => positionalCandidates([g], [row('g', over)]);
    expect(skip({ ply: 15 })).toEqual([]);
    expect(skip({ winBefore: 20, winAfter: 10 })).toEqual([]);
    expect(skip({ winBefore: 85, winAfter: 70 })).toEqual([]);
    expect(skip({ winAfter: 49 })).toEqual([]); // 6 points
    expect(skip({ winAfter: 20 })).toEqual([]); // a 35-point blunder
    expect(skip({ uci: 'b1d2' })).toEqual([]);
    expect(skip({ winAfter: undefined })).toEqual([]);
    expect(skip({}, game('g', { userColor: 'black' }))).toEqual([]);
    expect(skip({ bestLine: ['Bxf7+', 'Rxf7'] })).toEqual([]);
    expect(skip({ winBefore: 25, winAfter: 17 })).toHaveLength(1); // the edges count
  });
  it('skips time-scramble mistakes and given ids', () => {
    const m = (tags: MistakeRow['tags']): MistakeRow => ({ id: 'g:17', gameId: 'g', ply: 17, fen: FEN, playedUci: 'b2b4', tags, winDrop: 10, phase: 'middlegame', cls: 'inaccuracy' });
    expect(positionalCandidates([game('g')], [row('g')], [m(['time_trouble'])])).toEqual([]);
    expect(positionalCandidates([game('g')], [row('g')], [m([])])).toHaveLength(1);
    expect(positionalCandidates([game('g')], [row('g')], [], new Set(['g:17']))).toEqual([]);
  });
  it("draws errors that missed a positional tag first, carrying that tag, and none whose best move is a check or a capture", () => {
    const m = (id: string, tags: MistakeRow['tags']): MistakeRow => ({ id, gameId: id.split(':')[0], ply: 17, fen: FEN, playedUci: 'b2b4', tags, winDrop: 25, phase: 'middlegame', cls: 'mistake' });
    // h's reply captures, so the quiet-best rule alone would never draw it; t's best move is a tactic, and the page promises none
    const moves = [row('g'), row('h', { bestLine: ['Nbd2', 'Bxf2+'], winAfter: 20 }), row('k'), row('t', { bestUci: 'c4f7', bestLine: ['Bxf7+', 'Rxf7'] })];
    const got = positionalCandidates([game('g', { date: 9 }), game('h'), game('k'), game('t')], moves,
      [m('h:17', ['wrong_trade']), m('t:17', ['wrong_trade']), m('k:17', ['allowed_counterplay', 'pawn_break'] /* tagged before one per error */)]);
    expect(got.map((c) => [c.id, c.tag])).toEqual([['h:17', 'wrong_trade'], ['k:17', 'pawn_break'], ['g:17', undefined]]);
  });
  it("credits a drill attempt only to its position's tag; an untagged one is general practice", () => {
    const planned = { wrong_trade: 0, pawn_break: 0, passive_piece: 0, allowed_counterplay: 0 };
    const a = (tag?: MistakeRow['tags'][number]): AttemptRow => ({ puzzleId: 'x', mode: 'positional', solved: true, credit: 1, timeMs: 1, at: 5, ...(tag && { tag }) });
    const s = trainingStarts([a('pawn_break'), a('pawn_break'), a('wrong_trade'), a()], 0, planned);
    expect([s.pawn_break?.work, s.wrong_trade?.work, s.passive_piece?.work, s.allowed_counterplay?.work]).toEqual([2, 1, 0, 0]);
  });
});

describe('grading', () => {
  it('reads scores from the mover and counts mates as big', () => {
    expect(moverCp({ cp: 30 }, 'w')).toBe(30);
    expect(moverCp({ cp: 30 }, 'b')).toBe(-30);
    expect(moverCp({ mate: 2 }, 'w')).toBeGreaterThan(moverCp({ mate: 5 }, 'w'));
    expect(moverCp({ mate: -2 }, 'w')).toBeLessThan(-5000);
  });
  it('gives credit by win % lost', () => {
    expect(creditFor(0, true)).toEqual({ grade: 'best', credit: 1 });
    expect(creditFor(3.9, false)).toEqual({ grade: 'excellent', credit: 1 });
    expect(creditFor(4, false)).toEqual({ grade: 'good', credit: 0.5 });
    expect(creditFor(8, false)).toEqual({ grade: 'inaccurate', credit: 0.25 });
    expect(creditFor(11.9, false)).toEqual({ grade: 'inaccurate', credit: 0.25 });
    expect(creditFor(12, false)).toEqual({ grade: 'miss', credit: 0 });
  });

  // the top moves at depth 14 (searched while you think), and the deeper search that grades: scores differ from the first
  const top = [{ uci: 'b1d2', score: { cp: 40 } }, { uci: 'h2h3', score: { cp: 30 } }, { uci: 'b2b4', score: { cp: -20 } }, { uci: 'c1e3', score: { cp: -30 } }];
  const deep = [{ uci: 'b1d2', score: { cp: 35 } }, { uci: 'h2h3', score: { cp: 25 } }, { uci: 'a4a5', score: { cp: -105 } }, { uci: 'b2b4', score: { cp: -110 } }];
  const regrade = () => vi.fn(async (_fen: string, moves: string[]) => deep.filter((l) => moves.includes(l.uci)));
  it('grades from one search of the top three moves and yours, never mixing two searches', async () => {
    const r = regrade();
    expect(await gradePositional(FEN, 'h2h3', vi.fn().mockResolvedValue(top), r)).toMatchObject({ grade: 'excellent', credit: 1, lossCp: 10, mine: { cp: 25 } });
    expect(r).toHaveBeenLastCalledWith(FEN, ['b1d2', 'h2h3', 'b2b4']); // yours already among them: three moves
    expect(await gradePositional(FEN, 'b1d2', vi.fn().mockResolvedValue(top), r)).toMatchObject({ grade: 'best', lossCp: 0 });
    const g = await gradePositional(FEN, 'a4a5', vi.fn().mockResolvedValue(top), r);
    expect(r).toHaveBeenLastCalledWith(FEN, ['b1d2', 'h2h3', 'b2b4', 'a4a5']);
    expect(g).toMatchObject({ grade: 'miss', credit: 0, lossCp: 140, mine: { cp: -105 } });
    expect(g.top.map((l) => l.uci)).toEqual(['b1d2', 'h2h3', 'a4a5', 'b2b4']); // the grading search's lines
  });
  it('the top moves come first, then the grading search', async () => {
    const order: string[] = [];
    const t = vi.fn(async () => { order.push('top'); return top; });
    const r = vi.fn(async () => { order.push('grade'); return deep; });
    await gradePositional(FEN, 'a4a5', t, r);
    expect(order).toEqual(['top', 'grade']);
  });
  it('reads the side to move: Black wants a low score', async () => {
    const lines = [{ uci: 'c8e6', score: { cp: -50 } }, { uci: 'a8b8', score: { cp: 10 } }];
    expect(await gradePositional(BLACK_FEN, 'a8b8', vi.fn().mockResolvedValue(lines), vi.fn().mockResolvedValue(lines))).toMatchObject({ grade: 'good', lossCp: 60 });
  });
  it('45 centipawns at +4 cost nothing: as good as the best', async () => {
    const lines = [{ uci: 'c1e3', score: { cp: 460 } }, { uci: 'h2h3', score: { cp: 415 } }];
    expect(await gradePositional(FEN, 'h2h3', vi.fn().mockResolvedValue(lines), vi.fn().mockResolvedValue(lines))).toMatchObject({ grade: 'excellent', credit: 1 });
  });
  it('is unknown when the engine cannot say', async () => {
    expect(await gradePositional(FEN, 'h2h3', vi.fn().mockResolvedValue(undefined), vi.fn())).toEqual({ grade: 'unknown', credit: 0, top: [] });
    expect(await gradePositional(FEN, 'a4a5', vi.fn().mockResolvedValue(top), vi.fn().mockResolvedValue(undefined))).toMatchObject({ grade: 'unknown', top });
    expect(await gradePositional(FEN, 'a4a5', vi.fn().mockResolvedValue(top), vi.fn().mockResolvedValue(top))).toMatchObject({ grade: 'unknown', top }); // yours missing
    const r = vi.fn();
    expect(await gradePositional(FEN, 'a4a6', vi.fn().mockResolvedValue(top), r)).toMatchObject({ grade: 'unknown' }); // illegal
    expect(r).not.toHaveBeenCalled();
  });
});

describe('loadPositional', () => {
  beforeEach(async () => {
    await Promise.all([db.games, db.moves, db.mistakes, db.settings, db.puzzleAttempts].map((t) => t.clear()));
  });
  it('skips held-back games, speeds out of stats and positions answered in the last 30 days', async () => {
    const now = 100 * 864e5;
    await db.games.bulkPut([game('g'), game('old'), game('bullet', { speed: 'bullet' }) /* out of stats by default */,
      game('held', { importedAt: Date.now() + 1000 }), game('pending', { analysis: 'pending' })]);
    await db.moves.bulkPut(['g', 'old', 'bullet', 'held', 'pending'].map((id) => row(id)));
    await setFlag('selfReview', true);
    await db.puzzleAttempts.bulkAdd([
      { puzzleId: 'g:17', mode: 'positional', solved: true, credit: 0, timeMs: 1, at: now - 864e5 },
      { puzzleId: 'old:17', mode: 'positional', solved: true, credit: 1, timeMs: 1, at: now - 40 * 864e5 },
      { puzzleId: 'old:17', mode: 'threat', solved: true, timeMs: 1, at: now - 864e5 },
    ]);
    const { list, attempts } = await loadPositional(now);
    expect(list.map((c) => c.id)).toEqual(['old:17']);
    expect(attempts).toHaveLength(2);
  });
});

describe('positionalProgress', () => {
  it('compares the average credit of the last 7 days with before', () => {
    const now = 30 * 864e5;
    const a = (credit: number, daysAgo: number, mode: AttemptRow['mode'] = 'positional'): AttemptRow => ({ puzzleId: 'x', mode, solved: credit >= 0.5, credit, timeMs: 1, at: now - daysAgo * 864e5 });
    expect(positionalProgress([a(1, 1), a(0.5, 2), a(0, 3), a(0.25, 10), a(1, 1, 'threat')], now))
      .toEqual({ recent: { n: 3, creditPct: 50 }, before: { n: 1, creditPct: 25 } });
    expect(positionalProgress([], now)).toEqual({ recent: { n: 0, creditPct: 0 }, before: { n: 0, creditPct: 0 } });
  });
});
