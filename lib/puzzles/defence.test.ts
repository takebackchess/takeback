import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/lib/db';
import { setFlag } from '@/lib/settings';
import { band, defenceCandidates, defenceProgress, gradeDefence, loadDefence } from './defence';
import type { AttemptRow, GameRow, MistakeRow, MoveRow } from '@/lib/types';

vi.mock('@/lib/puzzles/refute', () => ({ gradeLines: vi.fn(), topMoves: vi.fn() }));

// Italian game after 8...h6: White's 9th move (ply 17); the eval is made up
const FEN = 'r1bq1rk1/1pp2pp1/p1np1n1p/2b1p3/P1B1P3/2PP1N2/1P3PPP/RNBQR1K1 w - - 0 9';
const BLACK_FEN = FEN.replace(' w ', ' b ');

const game = (id: string, extra: Partial<GameRow> = {}): GameRow => ({
  id, source: 'pgn', white: 'a', black: 'b', userColor: 'white', result: '*', speed: 'blitz', date: 1, pgn: '', importedAt: 0, analysis: 'done', ...extra,
});
const row = (gameId: string, over: Partial<MoveRow> = {}): MoveRow => ({ gameId, ply: 17, fen: FEN, san: 'b4', uci: 'b2b4', score: { cp: -400 },
  bestUci: 'b1d2', bestLine: ['Nbd2'], winBefore: 30, winAfter: 15, cls: 'mistake', ...over });

describe('defenceCandidates', () => {
  it('takes your worse-but-alive positions where your move gave more away, newest first', () => {
    const got = defenceCandidates([game('g'), game('h', { date: 5 })], [row('g'), row('h', { ply: 19 })]);
    expect(got.map((c) => c.id)).toEqual(['h:19', 'g:17']);
    expect(got[1]).toMatchObject({ gameId: 'g', ply: 17, fen: FEN, userColor: 'white', played: 'b4', playedScore: { cp: -400 } });
  });
  it('skips the opening, lost and level positions, small drops and the other side', () => {
    const skip = (over: Partial<MoveRow>, g = game('g')) => defenceCandidates([g], [row('g', over)]);
    expect(skip({ ply: 15 })).toEqual([]);
    expect(skip({ winBefore: 14, winAfter: 2 })).toEqual([]);
    expect(skip({ winBefore: 41, winAfter: 20 })).toEqual([]);
    expect(skip({ winAfter: 23 })).toEqual([]); // 7 points
    expect(skip({ winAfter: undefined })).toEqual([]);
    expect(skip({}, game('g', { userColor: 'black' }))).toEqual([]);
    expect(skip({ winBefore: 15, winAfter: 7 })).toHaveLength(1); // the edges count
    expect(skip({ winBefore: 40, winAfter: 0 })).toHaveLength(1); // a blunder too
  });
  it('skips time-scramble mistakes and given ids', () => {
    const m = (tags: MistakeRow['tags']): MistakeRow => ({ id: 'g:17', gameId: 'g', ply: 17, fen: FEN, playedUci: 'b2b4', tags, winDrop: 15, phase: 'middlegame', cls: 'mistake' });
    expect(defenceCandidates([game('g')], [row('g')], [m(['time_trouble'])])).toEqual([]);
    expect(defenceCandidates([game('g')], [row('g')], [m([])])).toHaveLength(1);
    expect(defenceCandidates([game('g')], [row('g')], [], new Set(['g:17']))).toEqual([]);
  });
});

describe('band', () => {
  it('holds within 5 win %, nearly within 10, else collapses', () => {
    expect(band({ cp: -200 }, { cp: -200 }, 'w').band).toBe('held');
    expect(band({ cp: -200 }, { cp: -260 }, 'w').band).toBe('held'); // about 4.7 win %
    expect(band({ cp: -200 }, { cp: -300 }, 'w').band).toBe('nearly'); // about 7.5
    expect(band({ cp: -200 }, { cp: -500 }, 'w').band).toBe('collapsed');
    expect(band({ cp: 200 }, { cp: 330 }, 'b').band).toBe('nearly'); // Black's view, about 9.5
    expect(band({ cp: -200 }, { cp: -100 }, 'w')).toMatchObject({ band: 'held', lossWin: 0, lossCp: 0 }); // better than the engine's pick
    expect(band({ cp: -300 }, { mate: -4 }, 'w').band).toBe('collapsed');
  });
});

describe('gradeDefence', () => {
  const top = [{ uci: 'b1d2', score: { cp: -200 } }, { uci: 'h2h3', score: { cp: -240 } }, { uci: 'b2b4', score: { cp: -500 } }, { uci: 'a4a5', score: { cp: -330 } }];
  const regrade = vi.fn(async (_fen: string, moves: string[]) => top.filter((l) => moves.includes(l.uci)));
  it('grades a move by the band, with credit, from the grading search', async () => {
    expect(await gradeDefence(FEN, 'b1d2', vi.fn().mockResolvedValue(top), regrade)).toMatchObject({ grade: 'held', credit: 1, lossCp: 0 });
    expect(await gradeDefence(FEN, 'h2h3', vi.fn().mockResolvedValue(top), regrade)).toMatchObject({ grade: 'held', credit: 1, lossCp: 40, mine: { cp: -240 } });
    expect(await gradeDefence(FEN, 'b2b4', vi.fn().mockResolvedValue(top), regrade)).toMatchObject({ grade: 'collapsed', credit: 0, lossCp: 300 });
    const g = await gradeDefence(FEN, 'a4a5', vi.fn().mockResolvedValue(top), regrade);
    expect(g).toMatchObject({ grade: 'nearly', credit: 0.5, lossCp: 130 });
    expect(regrade).toHaveBeenLastCalledWith(FEN, ['b1d2', 'h2h3', 'b2b4', 'a4a5']);
  });
  it('reads the side to move: Black wants a low score', async () => {
    const lines = [{ uci: 'c8e6', score: { cp: 200 } }, { uci: 'a8b8', score: { cp: 600 } }];
    expect(await gradeDefence(BLACK_FEN, 'a8b8', vi.fn().mockResolvedValue(lines), vi.fn().mockResolvedValue(lines))).toMatchObject({ grade: 'collapsed', lossCp: 400 });
  });
  it('never calls the move held that the game went wrong with (354)', async () => {
    const as = (uci: string, cost?: number) => gradeDefence(FEN, uci, vi.fn().mockResolvedValue(top), regrade, cost);
    expect(await as('h2h3', 9)).toMatchObject({ grade: 'nearly', credit: 0.5 });
    expect(await as('h2h3', 13)).toMatchObject({ grade: 'collapsed', credit: 0 });
    expect(await as('b1d2', 9)).toMatchObject({ grade: 'unknown', credit: 0, top: [{ uci: 'b1d2' }, {}, {}] }); // the two looks disagree: not counted
  });
  it('is unknown when the engine cannot say', async () => {
    expect(await gradeDefence(FEN, 'h2h3', vi.fn().mockResolvedValue(undefined), vi.fn())).toEqual({ grade: 'unknown', credit: 0, top: [] });
    expect(await gradeDefence(FEN, 'a4a5', vi.fn().mockResolvedValue(top), vi.fn().mockResolvedValue(undefined))).toMatchObject({ grade: 'unknown', top });
  });
});

describe('loadDefence', () => {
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
      { puzzleId: 'g:17', mode: 'defence', solved: true, credit: 0, timeMs: 1, at: now - 864e5 },
      { puzzleId: 'old:17', mode: 'defence', solved: true, credit: 1, timeMs: 1, at: now - 40 * 864e5 },
      { puzzleId: 'old:17', mode: 'threat', solved: true, credit: 1, timeMs: 1, at: now - 864e5 },
    ]);
    const { list, attempts } = await loadDefence(now);
    expect(list.map((c) => c.id)).toEqual(['old:17']);
    expect(attempts).toHaveLength(2);
  });
});

describe('defenceProgress', () => {
  it('compares the held rate of the last 7 days with before', () => {
    const now = 30 * 864e5;
    const a = (credit: number, daysAgo: number, mode: AttemptRow['mode'] = 'defence'): AttemptRow => ({ puzzleId: 'x', mode, solved: credit >= 0.5, credit, timeMs: 1, at: now - daysAgo * 864e5 });
    expect(defenceProgress([a(1, 1), a(0.5, 2), a(0, 3), a(1, 1), a(1, 10), a(1, 1, 'positional')], now))
      .toEqual({ recent: { n: 4, heldPct: 50 }, before: { n: 1, heldPct: 100 } });
    expect(defenceProgress([], now)).toEqual({ recent: { n: 0, heldPct: 0 }, before: { n: 0, heldPct: 0 } });
  });
});
