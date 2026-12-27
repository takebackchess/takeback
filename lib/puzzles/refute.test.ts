import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { alsoGood, disposeRefuteEngine, GRADE_DEPTH, gradeLines, refute, SOUND, soundMove, topMoves, weigh, weighOwn } from './refute';

const made = vi.hoisted(() => [] as { analyse: ReturnType<typeof import('vitest').vi.fn>; terminate: ReturnType<typeof import('vitest').vi.fn> }[]);
vi.mock('@/lib/engine/uci', async () => {
  const { vi } = await import('vitest');
  return {
    pickEngineFile: () => 'engine.js',
    Engine: vi.fn(function Engine() {
      const e = { analyse: vi.fn().mockResolvedValue({ bestUci: 'e7e5', score: {}, pv: [] }), terminate: vi.fn() };
      made.push(e);
      return e;
    }),
  };
});

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('refute', () => {
  afterEach(() => vi.useRealTimers());

  it('returns the engine best reply to the move', async () => {
    const analyse = vi.fn().mockResolvedValue({ bestUci: 'e7e5', score: {}, pv: [] });
    const r = await refute(START, 'e2e4', () => ({ analyse, terminate: vi.fn() }));
    expect(r).toBe('e7e5');
    expect(analyse.mock.calls[0][0]).toContain(' b ');
    expect(analyse.mock.calls[0][1]).toBe(10);
  });

  it('returns undefined when the engine rejects or the move is illegal', async () => {
    const bad = { analyse: vi.fn().mockRejectedValue(new Error('x')), terminate: vi.fn() };
    expect(await refute(START, 'e2e4', () => bad)).toBeUndefined();
    expect(await refute(START, 'e2e5', () => bad)).toBeUndefined();
  });

  it('gives a fresh engine 15s (cold start), then 5s, terminating it on timeout', async () => {
    vi.useFakeTimers();
    const hang = () => new Promise<never>(() => {});
    const eng = { analyse: vi.fn(hang), terminate: vi.fn() };
    let settled = false;
    const p = refute(START, 'e2e4', () => eng).finally(() => { settled = true; });
    await vi.advanceTimersByTimeAsync(5001);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await p).toBeUndefined();
    expect(eng.terminate).toHaveBeenCalled();

    const warm = { analyse: vi.fn().mockResolvedValueOnce({ bestUci: 'e7e5', score: {}, pv: [] }).mockImplementation(hang), terminate: vi.fn() };
    expect(await refute(START, 'e2e4', () => warm)).toBe('e7e5');
    const q = refute(START, 'e2e4', () => warm);
    await vi.advanceTimersByTimeAsync(5001);
    expect(await q).toBeUndefined();
    expect(warm.terminate).toHaveBeenCalled();
  });

  it('disposeRefuteEngine terminates and drops the shared engine', async () => {
    vi.stubGlobal('Worker', class {});
    vi.stubGlobal('crossOriginIsolated', false);
    expect(await refute(START, 'e2e4')).toBe('e7e5');
    expect(await refute(START, 'e2e4')).toBe('e7e5');
    expect(made).toHaveLength(1);
    disposeRefuteEngine();
    expect(made[0].terminate).toHaveBeenCalled();
    expect(await refute(START, 'e2e4')).toBe('e7e5');
    expect(made).toHaveLength(2);
    disposeRefuteEngine();
    vi.unstubAllGlobals();
  });

  it('does not import the analysis queue', () => {
    expect(readFileSync(new URL('./refute.ts', import.meta.url), 'utf8')).not.toMatch(/analysis\/queue/);
  });

  it('alsoGood: accepts a move within IMPRECISE win% of the best, from the mover side', async () => {
    const eng = (...cps: number[]) => {
      const analyse = vi.fn();
      cps.forEach((cp) => analyse.mockResolvedValueOnce({ bestUci: 'e7e5', score: { cp }, pv: [] }));
      return () => ({ analyse, terminate: vi.fn() });
    };
    expect(await alsoGood(START, 'g2g4', 'e2e4', eng(30, -150))).toBe(false);
    const B = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    expect(await alsoGood(B, 'g7g5', 'e7e5', eng(-30, 150))).toBe(false); // white POV scores, black mover
    // anything not plainly lost: both are weighed again in one search, and that decides, a quick yes too
    const together = (a: number, b: number) => vi.fn().mockResolvedValue([{ uci: 'e2e4', score: { cp: a } }, { uci: 'f2f4', score: { cp: b } }]);
    expect(await alsoGood(START, 'f2f4', 'e2e4', eng(30, 25), undefined, together(30, -100))).toBe(false);
    expect(await alsoGood(START, 'f2f4', 'e2e4', eng(30, 25), undefined, vi.fn().mockResolvedValue(undefined))).toBeUndefined();
    const again = together(30, -40);
    expect(await alsoGood(START, 'f2f4', 'e2e4', eng(30, -30), undefined, again)).toBe(false);
    expect(again).toHaveBeenCalledWith(START, ['e2e4', 'f2f4']);
    expect(await alsoGood(START, 'f2f4', 'e2e4', eng(30, -30), undefined, together(10, 20))).toBe(true);
    expect(await alsoGood(START, 'f2f4', 'e2e4', eng(30, -30), undefined, vi.fn().mockResolvedValue(undefined))).toBeUndefined();
    expect(await alsoGood(START, 'f2f4', 'e2e4', eng(30, -30), SOUND, together(30, -30))).toBe(true); // a repertoire drill: sound, if not the best
    expect(await alsoGood(START, 'g2g4', 'e2e4', eng(30, -150), SOUND)).toBe(false);
  });

  it("soundMove: measured against the engine's best move, not the file's own, which may be poor", async () => {
    // the file plays g4 (-150), the engine e4 (+30); h4 at -140 is as good as the file's and still poor
    const cps: Record<string, number> = { e2e4: 30, g2g4: -150, h2h4: -140, d2d4: 25 };
    const analyse = vi.fn(async (fen: string) => {
      const uci = Object.keys(cps).find((u) => { const c = new Chess(START); c.move({ from: u.slice(0, 2), to: u.slice(2) }); return c.fen() === fen; });
      return { bestUci: uci ? 'e7e5' : 'e2e4', score: { cp: uci ? cps[uci] : 30 }, pv: [] };
    });
    const eng = () => ({ analyse, terminate: vi.fn() });
    expect(await soundMove(START, 'h2h4', 'g2g4', eng)).toBe(false);
    const again = async (_: string, moves: string[]) => moves.map((uci) => ({ uci, score: { cp: cps[uci] }, pv: [] }));
    expect(await soundMove(START, 'd2d4', 'g2g4', eng, again)).toBe(true);
  });

  it("weigh: a move that gives something up and still wins is 'stronger'; the move played in the game never is", async () => {
    const eng = () => ({ analyse: vi.fn().mockResolvedValue({ bestUci: 'e7e5', score: { cp: 300 }, pv: [] }), terminate: vi.fn() });
    const say = (best: number, yours: number) => weigh(START, 'f2f4', 'e2e4', eng, undefined, vi.fn().mockResolvedValue([{ uci: 'e2e4', score: { cp: best } }, { uci: 'f2f4', score: { cp: yours } }]));
    expect(await say(410, 270)).toBe('stronger');
    expect(await say(300, 290)).toBe(true); // as good
    expect(await say(250, 150)).toBe(false); // no longer winning
    expect(await say(900, 190)).toBe(false); // still winning, but most of it is gone
    const m = { fen: START, playedUci: 'f2f4' }, by = vi.fn().mockResolvedValue('stronger');
    expect(await weighOwn(m, by)('g2g4', START, 'e2e4')).toBe('stronger');
    expect(await weighOwn(m, by)('f2f4', START, 'e2e4')).toBe(false);
  });

  it('alsoGood: undefined when the engine fails, so the caller stays strict', async () => {
    const bad = { analyse: vi.fn().mockRejectedValue(new Error('x')), terminate: vi.fn() };
    expect(await alsoGood(START, 'd2d4', 'e2e4', () => bad)).toBeUndefined();
  });
});

describe('topMoves', () => {
  const FEN = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
  it('reads the last depth of MultiPV lines, resets MultiPV and caches the answer', async () => {
    const setOption = vi.fn();
    const watch = vi.fn(async (_f: string, _l: unknown, on: (l: { depth: number; lines: { score: object; pv: string[] }[] }) => void) => {
      on({ depth: 13, lines: [{ score: { cp: 10 }, pv: ['d2d4'] }] });
      on({ depth: 14, lines: [{ score: { cp: 40 }, pv: ['f1b5', 'a7a6'] }, { score: { cp: 30 }, pv: ['f1c4'] }] });
      return { bestUci: 'f1b5', score: { cp: 40 }, pv: [] };
    });
    const factory = () => ({ watch, setOption, terminate: vi.fn() });
    expect(await topMoves(FEN, factory)).toEqual([{ uci: 'f1b5', score: { cp: 40 }, pv: ['f1b5', 'a7a6'] }, { uci: 'f1c4', score: { cp: 30 }, pv: ['f1c4'] }]);
    expect(setOption.mock.calls).toEqual([['MultiPV', 4], ['MultiPV', 1]]);
    await topMoves(FEN, factory);
    expect(watch).toHaveBeenCalledTimes(1);
  });
  it('a failed search is not cached', async () => {
    const fen = '4k3/8/8/8/8/8/8/4K2R w K - 0 1';
    const watch = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValue({});
    const factory = () => ({ watch, setOption: vi.fn(), terminate: vi.fn() });
    expect(await topMoves(fen, factory)).toBeUndefined();
    await topMoves(fen, factory);
    expect(watch).toHaveBeenCalledTimes(2);
  });
  it('gradeLines: one search of the given moves at GRADE_DEPTH, one line each', async () => {
    const setOption = vi.fn();
    const watch = vi.fn(async (_f: string, _l: unknown, on: (l: { depth: number; lines: { score: object; pv: string[] }[] }) => void) => {
      on({ depth: GRADE_DEPTH, lines: [{ score: { cp: 40 }, pv: ['f1b5'] }, { score: { cp: -60 }, pv: ['h2h4'] }] });
      return { bestUci: 'f1b5', score: { cp: 40 }, pv: [] };
    });
    expect(await gradeLines(FEN, ['f1b5', 'h2h4'], () => ({ watch, setOption, terminate: vi.fn() })))
      .toEqual([{ uci: 'f1b5', score: { cp: 40 }, pv: ['f1b5'] }, { uci: 'h2h4', score: { cp: -60 }, pv: ['h2h4'] }]);
    expect(watch.mock.calls[0][1]).toEqual({ depth: GRADE_DEPTH, searchmoves: ['f1b5', 'h2h4'] });
    expect(setOption.mock.calls).toEqual([['MultiPV', 2], ['Clear Hash', ''], ['MultiPV', 1]]); // nothing searched before may colour a verdict
  });
});
