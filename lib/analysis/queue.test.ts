import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Chess } from 'chess.js';
import { db } from '@/lib/db';
import { lichessToGame } from '@/lib/import/map';
import { ANALYSE_TIMEOUT_MS, ELSEWHERE_MS, RECHECK_BUDGET_MS, RECHECK_MS, analyseGame, createQueue, recheckDepth, recheckMoves, recheckPositions, retryFailed, type QueueState } from '@/lib/analysis/queue';
import { TAGGED_STRONG } from '@/lib/analysis/tags';
import { setLevel } from '@/lib/settings';
import type { Analysis } from '@/lib/engine/uci';
import type { GameRow } from '@/lib/types';

const START = new Chess().fen();
const MATE_PGN = '1. f3 e5 2. g4 Qh4#';
const fenAfter = (pgn: string) => { const c = new Chess(); c.loadPgn(pgn); return c.fen(); };

// Scripted engine: per-FEN overrides, else first legal move with cp 20.
function fakeEngine(script: Record<string, Partial<Analysis>> = {}) {
  const calls: string[] = [];
  return {
    calls,
    newGame: vi.fn(),
    terminate: vi.fn(),
    analyse: vi.fn(async (fen: string): Promise<Analysis> => {
      calls.push(fen);
      const m = new Chess(fen).moves({ verbose: true })[0];
      const uci = m.from + m.to + (m.promotion ?? '');
      return { bestUci: uci, score: { cp: 20 }, pv: [uci], ...script[fen] };
    }),
  };
}

const pgnGame = (id: string, pgn: string, date: number): GameRow => ({
  id, source: 'pgn', white: 'a', black: 'b', userColor: 'white', result: '*', date, pgn, importedAt: 0, analysis: 'pending',
});

const fixture = readFileSync('e2e/fixtures/lichess-games.ndjson', 'utf8').split(/\r?\n/).filter(Boolean)
  .map((l) => lichessToGame(JSON.parse(l), 'drnykterstein', 0));

function untilIdle(q: ReturnType<typeof createQueue>) {
  return new Promise<void>((res) => q.subscribe((s) => { if (s.status === 'idle') res(); }));
}

beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('analyseGame', () => {
  it('fixture game 2: engine on every non-terminal position, Lichess-scored ones included', async () => {
    const g = fixture[1];
    const e = fakeEngine();
    const { moves, lines } = await analyseGame(g, e);
    expect(moves).toHaveLength(34);
    expect(lines).toHaveLength(35);
    expect(g.lichessAnalysis!.some((a) => a.eval !== undefined || a.mate !== undefined)).toBe(true);
    const fens = [...moves.map((m) => m.fen), ...(lines[34] ? [fenAfter(g.pgn)] : [])];
    expect(e.calls).toEqual(fens);
    // best move and line always come from our engine
    for (const m of moves) {
      expect(m.bestUci).toBe(lines[m.ply - 1]!.bestUci);
      expect(m.bestLine!.length).toBeGreaterThan(0);
      expect(m.bestLine!.length).toBeLessThanOrEqual(5);
    }
  });

  it('mate: last move is best, winAfter 100, mated position never sent to the engine', async () => {
    const p3 = fenAfter('1. f3 e5 2. g4');
    const e = fakeEngine({ [p3]: { bestUci: 'd8h4', score: { mate: -1 }, pv: ['d8h4'] } });
    const { moves, lines } = await analyseGame(pgnGame('m', MATE_PGN, 1), e);
    expect(lines[4]).toBeUndefined();
    const last = moves[3];
    expect(last.cls).toBe('best');
    expect(last.winAfter).toBe(100);
    expect(last.score).toEqual({ cp: -10000 });
    expect(last.bestLine).toEqual(['Qh4#']);
    expect(e.calls).not.toContain(fenAfter(MATE_PGN));
    expect(e.calls).toHaveLength(4);
    expect(await db.evals.count()).toBe(4);
  });

  it('empty score is retried once, then throws', async () => {
    const e = fakeEngine({ [START]: { score: {} } });
    await expect(analyseGame(pgnGame('m', MATE_PGN, 1), e)).rejects.toThrow('no evaluation');
    expect(e.calls).toEqual([START, START]);
  });

  it('eval cache hit skips the engine; shallower cache is ignored', async () => {
    const fens = ['', '1. f3', '1. f3 e5', '1. f3 e5 2. g4'].map(fenAfter);
    await db.evals.bulkPut(fens.map((fen, i) => ({ fen, depth: i === 0 ? 10 : 20, bestUci: null, score: { cp: 0 }, pv: [], second: null })));
    const e = fakeEngine();
    await analyseGame(pgnGame('m', MATE_PGN, 1), e, 14);
    expect(e.calls).toEqual([START]);
  });

  it('an older one-line cache entry is searched again, and the gap to the second line is stored', async () => {
    await db.evals.put({ fen: START, depth: 20, bestUci: 'f2f3', score: { cp: 0 }, pv: [] });
    const e = fakeEngine({ [START]: { bestUci: 'f2f3', score: { cp: 0 }, pv: ['f2f3'], second: { cp: -400 } } });
    const { moves } = await analyseGame(pgnGame('m2', MATE_PGN, 1), e, 14);
    expect(e.calls).toContain(START);
    expect(moves[0].gap).toBeGreaterThan(30);
    expect((await db.evals.get(START))?.second).toEqual({ cp: -400 });
  });

  it('a second line one depth back pairs with the best line from that depth, so the gap compares one depth', async () => {
    const e = fakeEngine({ [START]: { bestUci: 'f2f3', score: { cp: 300 }, pv: ['f2f3'], second: { cp: 0 }, bestAtSecond: { cp: 10 } } });
    const { moves } = await analyseGame(pgnGame('m3', MATE_PGN, 1), e, 14);
    expect(moves[0].gap).toBeLessThan(2); // not the 25 that cp 300 against cp 0 would make
    expect((await db.evals.get(START))?.bestAtSecond).toEqual({ cp: 10 });
  });

  it('stalemate: final position scored cp 0 without the engine', async () => {
    const pgn = '1. e3 a5 2. Qh5 Ra6 3. Qxa5 h5 4. h4 Rah6 5. Qxc7 f6 6. Qxd7+ Kf7 7. Qxb7 Qd3 8. Qxb8 Qh7 9. Qxc8 Kg6 10. Qe6';
    const final = fenAfter(pgn);
    expect(new Chess(final).isStalemate()).toBe(true);
    const e = fakeEngine();
    const { moves } = await analyseGame(pgnGame('s', pgn, 1), e);
    expect(moves.at(-1)!.score).toEqual({ cp: 0 });
    expect(e.calls).not.toContain(final);
  });

  it('white delivers mate: last move best, winAfter 100', async () => {
    const pgn = '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#';
    const e = fakeEngine({ [fenAfter('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6')]: { bestUci: 'h5f7', score: { mate: 1 }, pv: ['h5f7'] } });
    const last = (await analyseGame(pgnGame('w', pgn, 1), e)).moves.at(-1)!;
    expect(last.cls).toBe('best');
    expect(last.winAfter).toBe(100);
    expect(e.calls).not.toContain(fenAfter(pgn));
  });

  it('play continued from a drawn position (halfmove 100): no throw, drawn positions skip the engine', async () => {
    const pgn = '[SetUp "1"]\n[FEN "8/8/4k3/8/8/4K3/4P3/8 w - - 100 80"]\n\n80. Kd3 Kd5';
    const e = fakeEngine();
    const { moves, lines } = await analyseGame(pgnGame('d', pgn, 1), e);
    expect(moves).toHaveLength(2);
    expect(lines).toEqual([undefined, undefined, undefined]);
    expect(moves[0]).toMatchObject({ score: { cp: 0 }, bestUci: undefined, bestLine: undefined });
    expect(e.calls).toEqual([]);
  });
});

describe('deep pass', () => {
  const PGN = '1. e4 e5 2. Nf3 Nc6';
  const [P2, P3] = [fenAfter('1. e4 e5'), fenAfter('1. e4 e5 2. Nf3')];
  // `bad` positions score cp -500 (below `upTo`, cp 20 from there): 2. Nf3 looks like a blunder at depth 14 and is
  // fine deeper. A capped search of P3 stops at depth 18.
  const deepEngine = (bad = [P3], upTo = 20) => {
    const calls: [string, number, number | undefined][] = [];
    const analyse = vi.fn(async (fen: string, depth: number, movetimeMs?: number): Promise<Analysis> => {
      calls.push([fen, depth, movetimeMs]);
      const m = new Chess(fen).moves({ verbose: true })[0];
      const uci = m.from + m.to + (m.promotion ?? '');
      return { bestUci: uci, pv: [uci], score: { cp: bad.includes(fen) && depth < upTo ? -500 : 20 }, ...(movetimeMs && fen === P3 && { depth: 18 }) };
    });
    return { calls, analyse };
  };

  it('re-checks only the flagged move of the player, reclassifies it and stores the depth', async () => {
    const e = deepEngine();
    const shallow = await analyseGame(pgnGame('d', PGN, 1), e, 14);
    expect(shallow.moves[2].cls).toBe('blunder');
    await db.evals.clear();
    e.calls.length = 0;
    const { moves } = await analyseGame(pgnGame('d', PGN, 1), e, 14, undefined, { recheck: true });
    // the pass at 14 on all five positions, then the blunder's two positions at 20 with the time cap
    expect(e.calls.slice(5)).toEqual([[P2, 20, RECHECK_MS], [P3, 20, RECHECK_MS]]);
    expect(moves[2].cls).not.toBe('blunder');
    expect(moves[2].depth).toBe(18); // the shallower of its positions: P3 stopped at 18
    expect(moves[1].depth).toBe(14);
    expect((await db.evals.get(P3))?.depth).toBe(18);
  });

  it('the opponent\'s errors and positions already searched deep enough are not searched again', async () => {
    // white's 2. Nf3 is the blunder, black's 2... Nc6 holds: as Black nothing is searched again
    const e = deepEngine([P3, fenAfter(PGN)]);
    const g = { ...pgnGame('b', PGN, 1), userColor: 'black' as const };
    const { moves } = await analyseGame(g, e, 14, undefined, { recheck: true });
    expect(moves[2].cls).toBe('blunder');
    expect(e.calls.filter(([, d]) => d > 14)).toEqual([]);
    // as White at depth 20 the blunder stands and its positions are already that deep
    await db.evals.clear();
    const e2 = deepEngine([P3], 99);
    const w = await analyseGame(pgnGame('w', PGN, 1), e2, 20, undefined, { recheck: true });
    expect(w.moves[2]).toMatchObject({ cls: 'blunder', depth: 20 });
    expect(e2.calls.filter(([, , t]) => t)).toEqual([]);
  });

  it('recheckDepth: 20, the analysis depth when higher, at most 22', () => {
    expect([14, 20, 21, 30].map(recheckDepth)).toEqual([20, 20, 21, 22]);
  });

  it('at the strong level inaccuracies are re-checked too', () => {
    const g = pgnGame('i', PGN, 1);
    const m = { gameId: 'i', ply: 21, fen: P2, san: 'Nf3', uci: 'g1f3', bestUci: 'd2d4', winBefore: 50, winAfter: 38, cls: 'inaccuracy' as const };
    expect(recheckMoves(g, [m])).toEqual([]);
    expect(recheckMoves(g, [m], TAGGED_STRONG)).toEqual([0]);
  });

  it('the moves depth changes most come first: inaccuracies, then mistakes smallest first, the rest, blunders last', () => {
    const g = pgnGame('o', PGN, 1);
    const row = (ply: number, cls: 'inaccuracy' | 'mistake' | 'blunder' | 'good', winAfter: number) =>
      ({ gameId: 'o', ply, fen: P2, san: 'Nf3', uci: 'g1f3', bestUci: 'd2d4', winBefore: 50, winAfter, cls });
    // ply 3: a repertoire move losing 6% (rest); 21: a blunder (−40); 23: a mistake (−28); 25: a mistake (−22);
    // 27: a blunder (−35); 29: an inaccuracy (−12)
    const moves = [row(3, 'good', 44), row(21, 'blunder', 10), row(23, 'mistake', 22), row(25, 'mistake', 28), row(27, 'blunder', 15), row(29, 'inaccuracy', 38)];
    expect(recheckMoves(g, moves)).toEqual([3, 2, 0, 4, 1]);
    expect(recheckMoves(g, moves, TAGGED_STRONG)).toEqual([5, 3, 2, 0, 4, 1]);
  });

  it('the budget: by speed for a game of 40 moves, a shorter game its share, as positions of RECHECK_MS', () => {
    const at = (speed: string | undefined, plies: number, timeControl?: string) => recheckPositions({ speed, timeControl }, plies);
    expect([at('bullet', 80), at('blitz', 80), at('rapid', 120), at('classical', 80), at(undefined, 80, '1/259200'), at(undefined, 80)])
      .toEqual([5, 10, 20, 20, 20, 20]);
    expect([at('blitz', 40), at('rapid', 30), at('blitz', 10)]).toEqual([5, 7, 2]); // at least one move's two positions
    expect(RECHECK_BUDGET_MS.blitz / RECHECK_MS).toBe(10);
  });

  it('positions scored by the PGN or Lichess are not searched again', async () => {
    const pgn = '1. e4 { [%eval 0.2] } e5 { [%eval 0.2] } 2. Nf3 { [%eval -5.0] } Nc6 { [%eval -5.0] }';
    const e = deepEngine();
    const { moves } = await analyseGame(pgnGame('g', pgn, 1), e, 14, undefined, { recheck: true });
    expect(moves[2].cls).toBe('blunder');
    expect(e.calls.filter(([, , t]) => t)).toEqual([]);
  });

  it('within the budget, both positions of a move or neither, reported as their own phase', async () => {
    // every white move drops to cp -500 at depth 14 (fine deeper), so every one of them is a blunder
    const pgn = '1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8 5. Nf3 Nf6 6. Ng1 Ng8';
    const analyse = vi.fn(async (fen: string, depth: number): Promise<Analysis> => {
      const m = new Chess(fen).moves({ verbose: true })[0];
      const uci = m.from + m.to;
      return { bestUci: uci, pv: [uci], score: { cp: fen.split(' ')[1] === 'b' && depth < 20 ? -500 : 0 } };
    });
    const progress: [number, number, string | undefined][] = [];
    const g = { ...pgnGame('c', pgn, 1), timeControl: '600+5' }; // rapid, 12 plies: 60 s × 12/80 = 9 s, three positions
    expect(recheckPositions(g, 12)).toBe(3);
    const { moves } = await analyseGame(g, { analyse }, 14, (d, t, p) => progress.push([d, t, p]), { recheck: true });
    const deep = analyse.mock.calls.filter(([, d]) => d === 20).map(([fen]) => fen);
    expect(deep).toEqual(moves.slice(0, 2).map((m) => m.fen)); // P0, P1: the first white move's; no lone third position
    expect(moves.filter((m, i) => i % 2 === 0 && m.cls === 'blunder').map((m) => m.ply)).toEqual([3, 5, 7, 9, 11]);
    expect(progress.filter(([, , p]) => p === 'deep')).toEqual([[1, 2, 'deep'], [2, 2, 'deep']]);
    expect(progress.filter(([, , p]) => !p).at(-1)).toEqual([13, 13, undefined]);
  });

  it('a position an earlier deep pass reached is not searched again, even short of depth 20', async () => {
    const e = deepEngine([P3], 99); // the blunder stands deeper; P3 stops at 18 when time-capped
    await analyseGame(pgnGame('d', PGN, 1), e, 14, undefined, { recheck: true });
    expect(e.calls.filter(([, , t]) => t)).toHaveLength(2);
    e.calls.length = 0;
    await analyseGame(pgnGame('d', PGN, 1), e, 14, undefined, { recheck: true });
    expect(e.calls).toEqual([]);
  });
});

describe('queue', () => {
  it('pause then resume finishes; writes moves, accuracy and done', async () => {
    const e = fakeEngine();
    const q = createQueue(() => e);
    await db.games.add(pgnGame('m', MATE_PGN, 1));
    e.analyse.mockImplementationOnce(async () => { q.pause(); return { bestUci: 'f2f3', score: { cp: 20 }, pv: [] }; });
    const states: QueueState[] = [];
    q.start();
    q.start(); // no-op
    q.subscribe((s) => states.push(s));
    await vi.waitFor(() => expect(states.at(-1)!.status).toBe('paused'));
    expect(e.analyse).toHaveBeenCalledTimes(1);
    const idle = untilIdle(q);
    q.resume();
    await idle;
    expect(e.newGame).toHaveBeenCalledTimes(1);
    const g = await db.games.get('m');
    expect(g!.analysis).toBe('done');
    expect(g!.accuracy!.white).toBeGreaterThanOrEqual(0);
    expect(await db.moves.where('gameId').equals('m').count()).toBe(4);
    expect((await db.opportunities.where('gameId').equals('m').toArray()).map((o) => o.ply)).toEqual([1, 3]);
  });

  it('engine error marks game error, fresh engine analyses the next game', async () => {
    const bad = fakeEngine();
    bad.analyse.mockRejectedValue(new Error('boom'));
    const good = fakeEngine();
    const factory = vi.fn().mockReturnValueOnce(bad).mockReturnValueOnce(good);
    const q = createQueue(factory);
    await db.games.bulkAdd([pgnGame('b', '1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#', 1), pgnGame('a', MATE_PGN, 2)]);
    q.start();
    await untilIdle(q);
    expect(await db.games.get('a')).toMatchObject({ analysis: 'error', error: 'boom' });
    expect(bad.terminate).toHaveBeenCalled();
    expect((await db.games.get('b'))!.analysis).toBe('done');
    expect(factory).toHaveBeenCalledTimes(2);
  });
  it('processes pending games newest first', async () => {
    const q = createQueue(() => fakeEngine());
    await db.games.bulkAdd([pgnGame('old', MATE_PGN, 1), pgnGame('new', MATE_PGN, 3), pgnGame('mid', MATE_PGN, 2)]);
    const order: string[] = [];
    q.subscribe((s) => { if (s.gameId && order.at(-1) !== s.gameId) order.push(s.gameId); });
    q.start();
    await untilIdle(q);
    expect(order).toEqual(['new', 'mid', 'old']);
  });
  it('a start() while the last pass looks for re-tagged games is not lost: games imported then are analysed', async () => {
    const q = createQueue(() => fakeEngine());
    const where = db.games.where.bind(db.games);
    let calls = 0, release!: (ids: GameRow[]) => void;
    const held = new Promise<GameRow[]>((r) => (release = r));
    // the second query is the last pass's re-tagged lookup: held open while a game is imported and start() called
    vi.spyOn(db.games, 'where').mockImplementation(((i: string) => (++calls === 2
      ? { equals: () => ({ filter: () => ({ sortBy: () => held }) }) }
      : where(i))) as unknown as typeof db.games.where);
    q.start();
    await vi.waitFor(() => expect(calls).toBe(2));
    await db.games.add(pgnGame('late', MATE_PGN, 1));
    q.start();
    const idle = untilIdle(q);
    release([]);
    await idle;
    expect((await db.games.get('late'))!.analysis).toBe('done');
  });
  it('a game the player asks for goes first, and the run reports its time per game', async () => {
    const q = createQueue(() => fakeEngine());
    await db.games.bulkAdd([pgnGame('old', MATE_PGN, 1), pgnGame('new', MATE_PGN, 3), pgnGame('mid', MATE_PGN, 2)]);
    const order: string[] = [];
    let timed = false;
    q.subscribe((s) => { if (s.gameId && order.at(-1) !== s.gameId) order.push(s.gameId); if (s.msPerGame !== undefined) timed = true; });
    q.prioritise('old');
    q.start();
    await untilIdle(q);
    expect(order).toEqual(['old', 'new', 'mid']);
    expect(timed).toBe(true);
  });
  it('counts games through the run for "game n of m"', async () => {
    const q = createQueue(() => fakeEngine());
    await db.games.bulkAdd([pgnGame('old', MATE_PGN, 1), pgnGame('new', MATE_PGN, 3), pgnGame('mid', MATE_PGN, 2)]);
    const seen: string[] = [];
    q.subscribe((s) => { if (s.gameId && s.status === 'running') seen.push(`${s.finished + 1}/${s.finished + s.pending}`); });
    q.start();
    await untilIdle(q);
    expect([...new Set(seen)]).toEqual(['1/3', '2/3', '3/3']);
    let last!: QueueState;
    q.subscribe((s) => (last = s));
    expect(last.finished).toBe(0);
  });
  it('a re-tagged game gets the deep pass alone, from the eval cache, after the pending games', async () => {
    const e = fakeEngine();
    const q = createQueue(() => e);
    await db.games.add(pgnGame('m', MATE_PGN, 1));
    q.start();
    await untilIdle(q);
    // as re-tagged to the strong level: a review card on a mistake row the deeper pass no longer finds
    await setLevel('strong');
    await db.games.update('m', { recheck: true });
    await db.mistakes.put({ id: 'm:99', gameId: 'm', ply: 99, fen: START, playedUci: 'e2e4', tags: [], winDrop: 25, phase: 'opening', cls: 'mistake' });
    await db.cards.put({ id: 'm:99', mistakeId: 'm:99', due: 0, fsrs: {} as never });
    e.analyse.mockClear();
    await db.games.add(pgnGame('p', MATE_PGN.replace('f3', 'f4'), 2));
    const order: string[] = [];
    const seen: Pick<QueueState, 'pending' | 'light' | 'finished'>[] = [];
    q.subscribe((s) => {
      if (s.gameId && order.at(-1) !== s.gameId) { order.push(s.gameId); seen.push({ pending: s.pending, light: s.light, finished: s.finished }); }
    });
    q.start();
    await untilIdle(q);
    expect(order).toEqual(['p', 'm']);
    // the light check is shown apart: not a waiting game, not "game 2 of 2"
    expect(seen).toEqual([{ pending: 1, light: false, finished: 0 }, { pending: 0, light: true, finished: 0 }]);
    const g = await db.games.get('m');
    expect(g).toMatchObject({ analysis: 'done', errorsFrom: 'inaccuracy' });
    expect(g!.recheck).toBeUndefined();
    expect(await db.mistakes.get('m:99')).toBeDefined(); // its card keeps its position
    // the pending game's positions only: every position of the re-tagged one came from the cache, read at the depth it
    // was analysed at (14), not the strong level's 18 (W27), at which the pending game searches its start position again
    expect(e.analyse.mock.calls.map(([fen]) => fen)).toEqual([START, ...['1. f4', '1. f4 e5', '1. f4 e5 2. g4'].map(fenAfter)]);
  });
  it('a re-tagged game missing from the eval cache is left as it was, flag included, for a device that has the cache', async () => {
    const e = fakeEngine();
    const q = createQueue(() => e);
    await db.games.add(pgnGame('m', MATE_PGN, 1));
    q.start();
    await untilIdle(q);
    await db.evals.clear();
    await db.games.update('m', { recheck: true });
    const before = await db.moves.where('gameId').equals('m').toArray();
    e.analyse.mockClear();
    q.start();
    await untilIdle(q);
    expect(e.analyse).not.toHaveBeenCalled();
    expect((await db.games.get('m'))!.recheck).toBe(true); // it syncs: clearing it would cancel the pass elsewhere
    expect(await db.moves.where('gameId').equals('m').toArray()).toEqual(before);
    q.start(); // not tried again this session: straight back to idle
    await untilIdle(q);
    expect(e.analyse).not.toHaveBeenCalled();
  });
  it('a throwing subscriber does not break the queue', async () => {
    const q = createQueue(() => fakeEngine());
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => q.subscribe(() => { throw new Error('listener'); })).not.toThrow();
    await db.games.add(pgnGame('m', MATE_PGN, 1));
    q.start();
    await untilIdle(q);
    expect((await db.games.get('m'))!.analysis).toBe('done');
  });

  it('engine timeout marks game error, next game still analysed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const stuck = fakeEngine();
    stuck.analyse.mockReturnValue(new Promise<Analysis>(() => {}));
    const good = fakeEngine();
    const q = createQueue(vi.fn().mockReturnValueOnce(stuck).mockReturnValueOnce(good));
    await db.games.bulkAdd([pgnGame('a', MATE_PGN, 2), pgnGame('b', '1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#', 1)]);
    q.start();
    await vi.waitFor(() => expect(stuck.analyse).toHaveBeenCalled());
    const idle = untilIdle(q);
    vi.advanceTimersByTime(ANALYSE_TIMEOUT_MS);
    await idle;
    expect(await db.games.get('a')).toMatchObject({ analysis: 'error', error: 'engine timed out' });
    expect(stuck.terminate).toHaveBeenCalled();
    expect((await db.games.get('b'))!.analysis).toBe('done');
  });

  it('failed game update rolls back the moves write', async () => {
    const q = createQueue(() => fakeEngine());
    await db.games.add(pgnGame('m', MATE_PGN, 1));
    vi.spyOn(db.games, 'update').mockRejectedValueOnce(new Error('disk'));
    q.start();
    await untilIdle(q);
    expect(await db.moves.where('gameId').equals('m').count()).toBe(0);
    expect(await db.opportunities.count()).toBe(0);
    expect(await db.games.get('m')).toMatchObject({ analysis: 'error', error: 'disk' });
  });

  it.each(['engine did not start', 'terminated', 'engine failed: boom'])(
    'engine-level failure "%s" leaves the game pending and stops the queue with an error', async (msg) => {
      const dead = fakeEngine();
      dead.analyse.mockRejectedValue(new Error(msg));
      const q = createQueue(() => dead);
      await db.games.add(pgnGame('a', MATE_PGN, 1));
      const errored = new Promise<QueueState>((res) => q.subscribe((s) => { if (s.status === 'error') res(s); }));
      q.start();
      expect((await errored).error).toBe(msg);
      expect(await db.games.get('a')).toMatchObject({ analysis: 'pending' });
      expect(dead.terminate).toHaveBeenCalled();
    });

  it('terminates the engine before the game update is awaited', async () => {
    const bad = fakeEngine();
    bad.analyse.mockRejectedValue(new Error('boom'));
    const q = createQueue(() => bad);
    await db.games.add(pgnGame('a', MATE_PGN, 1));
    let terminatedAtUpdate: boolean | undefined;
    const upd = db.games.update.bind(db.games);
    vi.spyOn(db.games, 'update').mockImplementation(((...a: Parameters<typeof upd>) => {
      terminatedAtUpdate ??= bad.terminate.mock.calls.length > 0;
      return upd(...a);
    }) as typeof db.games.update);
    q.start();
    await untilIdle(q);
    expect(terminatedAtUpdate).toBe(true);
  });

  describe('two tabs (180)', () => {
    // two queues on one database, as two open tabs are; the locks are the browser's own API, here Node's
    it.runIf(globalThis.navigator?.locks)('analyse every game once between them', async () => {
      const slow = () => {
        const e = fakeEngine(), analyse = e.analyse.getMockImplementation()!;
        e.analyse.mockImplementation(async (fen) => { await new Promise((r) => setTimeout(r, 2)); return analyse(fen); });
        return e;
      };
      const a = slow(), b = slow(), one = createQueue(() => a), two = createQueue(() => b);
      const PGNS = ['1. e4 e5', '1. d4 d5', '1. c4 c5', '1. b4 b5'];
      await db.games.bulkAdd(PGNS.map((pgn, i) => pgnGame(`g${i}`, pgn, i)));
      await db.evals.clear();
      one.start();
      two.start();
      await vi.waitFor(async () => expect(await db.games.where('analysis').equals('done').count()).toBe(4), { timeout: 10_000 });
      await Promise.all([untilIdle(one), untilIdle(two)]);
      expect(a.newGame.mock.calls.length + b.newGame.mock.calls.length).toBe(4);
      expect(Math.min(a.newGame.mock.calls.length, b.newGame.mock.calls.length)).toBeGreaterThan(0);
    });

    it.runIf(globalThis.navigator?.locks)('a game another tab holds is waited for, and taken over when that tab is gone', async () => {
      let close!: () => void;
      const held = new Promise<void>((r) => (close = r));
      void navigator.locks.request('blindspot-analysis:m', () => held);
      const e = fakeEngine(), q = createQueue(() => e);
      await db.games.add(pgnGame('m', MATE_PGN, 1));
      q.start();
      await new Promise((r) => setTimeout(r, 100));
      expect(e.newGame).not.toHaveBeenCalled();
      const idle = untilIdle(q);
      close();
      await idle;
      expect((await db.games.get('m'))!.analysis).toBe('done');
    }, ELSEWHERE_MS + 10_000);

    it('a browser without locks analyses as before', async () => {
      vi.stubGlobal('navigator', {});
      try {
        const q = createQueue(() => fakeEngine());
        await db.games.add(pgnGame('m', MATE_PGN, 1));
        q.start();
        await untilIdle(q);
        expect((await db.games.get('m'))!.analysis).toBe('done');
      } finally { vi.unstubAllGlobals(); }
    });

    it('a tab opened during a pause in another one is paused too (254)', async () => {
      type Tabs = NonNullable<Parameters<typeof createQueue>[1]>;
      const ends: Tabs[] = [0, 1].map((i) => ({ onmessage: null, postMessage: (data: unknown) => ends[1 - i].onmessage?.call({} as BroadcastChannel, { data } as MessageEvent) }));
      const one = createQueue(() => fakeEngine(), ends[0]);
      one.pause();
      const two = createQueue(() => fakeEngine(), ends[1]);
      expect([one.paused(), two.paused()]).toEqual([true, true]);
      one.resume();
      expect([one.paused(), two.paused(), createQueue(() => fakeEngine(), ends[1]).paused()]).toEqual([false, false, false]);
    });

    it('a queue paused before it has counted says how many games wait, also those imported meanwhile (254)', async () => {
      await db.games.add(pgnGame('m', MATE_PGN, 1));
      const q = createQueue(() => fakeEngine());
      let s!: QueueState;
      q.subscribe((x) => { s = x; });
      q.pause();
      q.start();
      await vi.waitFor(() => expect(s).toMatchObject({ status: 'paused', pending: 1 }));
      await db.games.add(pgnGame('n', MATE_PGN, 2));
      q.start();
      await vi.waitFor(() => expect(s).toMatchObject({ status: 'paused', pending: 2 }));
      q.resume();
      await vi.waitFor(() => expect(s).toMatchObject({ status: 'idle', pending: 0 }));
    });

    it('Pause and Resume in one hold and free the other', async () => {
      type Tabs = NonNullable<Parameters<typeof createQueue>[1]>;
      const ends: Tabs[] = [0, 1].map((i) => ({ onmessage: null, postMessage: (data: unknown) => ends[1 - i].onmessage?.call({} as BroadcastChannel, { data } as MessageEvent) }));
      const one = createQueue(() => fakeEngine(), ends[0]), two = createQueue(() => fakeEngine(), ends[1]);
      await db.games.add(pgnGame('m', MATE_PGN, 1));
      one.pause();
      let s!: QueueState;
      two.subscribe((x) => { s = x; });
      two.start();
      expect([two.paused(), s.status]).toEqual([true, 'paused']);
      const idle = new Promise<void>((ok) => two.subscribe((x) => { if (x.status === 'idle') ok(); }));
      one.resume();
      expect([two.paused(), s.status]).toEqual([false, 'running']);
      await idle;
      expect((await db.games.get('m'))!.analysis).toBe('done');
    });
  });
});

describe('retryFailed', () => {
  it('resets error games to pending and clears the message', async () => {
    await db.games.bulkAdd([
      { ...pgnGame('a', MATE_PGN, 1), analysis: 'error', error: 'boom' },
      { ...pgnGame('b', MATE_PGN, 2), analysis: 'done' },
    ]);
    expect(await retryFailed()).toBe(1);
    const a = await db.games.get('a');
    expect(a!.analysis).toBe('pending');
    expect(a!.error).toBeUndefined();
    expect((await db.games.get('b'))!.analysis).toBe('done');
  });
});
