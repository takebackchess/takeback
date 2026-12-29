import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/lib/db';
import { setFlag } from '@/lib/settings';
import type { Critical } from './critical';
import type { Puzzle } from './data';
import { isForcing, loadClock, loadPace, nextPace, ownPositions, PACE, savePace, SESSION, type Pace } from './clockDrill';
import type { GameRow } from '@/lib/types';

const pick = vi.hoisted(() => vi.fn());
vi.mock('./data', async (real) => ({ ...(await real<typeof import('./data')>()), pickPuzzle: pick }));

const QUIET = { fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', bestUci: 'g1f3' };
const TAKES = { fen: 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', bestUci: 'e4d5' };
const moment = (id: string, extra: Partial<Critical> = {}): Critical => ({ id, gameId: id.split(':')[0], ply: Number(id.split(':')[1]), ...QUIET, gap: 20, found: false, date: 0, ...extra });
const game = (id: string, critical: Critical[], extra: Partial<GameRow> = {}): GameRow => ({
  id, source: 'pgn', white: 'a', black: 'b', userColor: 'white', result: '*', timeControl: '180+0', speed: 'blitz', date: 0, pgn: '', importedAt: 0, analysis: 'done', critical, ...extra });
// the opponent plays 1.e4, you take nothing: 1...e5
const puzzle = (n: number): Puzzle => ({ id: `p${n}`, fen: QUIET.fen, moves: ['e2e4', 'e7e5'], rating: 700, themes: ['oneMove'] });

describe('nextPace', () => {
  const run = (p: Pace, ...found: boolean[]) => found.reduce(nextPace, p);
  it('starts at 30 seconds; three right in a row take 5 off, a miss gives 5 back', () => {
    expect(PACE.ms).toBe(30_000);
    expect(run(PACE, true, true)).toEqual({ ms: 30_000, run: 2 });
    expect(run(PACE, true, true, true)).toEqual({ ms: 25_000, run: 0 });
    expect(run(PACE, true, true, false)).toEqual({ ms: 35_000, run: 0 });
  });
  it('stays between 10 and 60 seconds', () => {
    expect(run({ ms: 10_000, run: 2 }, true).ms).toBe(10_000);
    expect(run({ ms: 60_000, run: 0 }, false).ms).toBe(60_000);
  });
});

describe('ownPositions', () => {
  it('leaves out the opening and what rests; due again first, then captures and checks, then the clearest', () => {
    const list = [moment('g:11'), moment('g:13', { gap: 30 }), moment('g:15', { gap: 60 }), moment('g:17', TAKES), moment('g:19'), moment('g:21')];
    expect(ownPositions(list, new Set(['g:21']), new Set(['g:19'])).map((p) => p.id)).toEqual(['g:19', 'g:17', 'g:15', 'g:13']);
  });
  it('knows a forcing move', () => {
    expect([isForcing(TAKES), isForcing(QUIET)]).toEqual([true, false]);
  });
});

describe('loadClock', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map((t) => t.clear()));
    let n = 0;
    pick.mockReset().mockImplementation(async () => puzzle(n++));
  });

  it('gives a player with no games ten puzzles, 300 under their rating', async () => {
    const { list } = await loadClock(1000);
    expect(list).toHaveLength(SESSION);
    expect(list[0]).toMatchObject({ id: 'p0', bestUci: 'e7e5' });
    expect(list[0].fen).toContain(' b KQkq');
    expect(list[0].game).toBeUndefined();
    const { rating } = await (await import('./rating')).getRating();
    expect(pick.mock.calls[0][1]).toBe(Math.max(300, rating - 300));
    expect(pick.mock.calls[9][2].has('p8')).toBe(true); // never the same one twice
  });

  it('fills up your own with puzzles, captures and checks first', async () => {
    await db.games.bulkAdd([game('g', [moment('g:15'), moment('g:17', TAKES)])]);
    const { list } = await loadClock(1000);
    expect(list).toHaveLength(SESSION);
    expect(list[0]).toMatchObject({ id: 'g:17', game: { id: 'g', ply: 17 } });
    expect(list.filter((p) => p.game)).toHaveLength(2);
  });

  it('asks no puzzle when your own games fill the round', async () => {
    await db.games.add(game('g', Array.from({ length: 14 }, (_, i) => moment(`g:${13 + 2 * i}`))));
    const { list } = await loadClock(1000);
    expect(list.filter((p) => p.game)).toHaveLength(SESSION);
    expect(pick).not.toHaveBeenCalled();
  });

  it('leaves out a held game and a speed left out of the stats', async () => {
    await setFlag('selfReview', true);
    await db.games.bulkAdd([game('b', [moment('b:15')], { speed: 'bullet' }), game('h', [moment('h:15')], { importedAt: Date.now() + 1000 }), game('g', [moment('g:15')])]);
    expect((await loadClock(1000)).list.filter((p) => p.game).map((p) => p.id)).toEqual(['g:15']);
    await setFlag('selfReview', false);
  });

  it('keeps your own positions when the puzzles cannot load', async () => {
    pick.mockRejectedValue(new Error('offline'));
    await db.games.add(game('g', [moment('g:15')]));
    expect((await loadClock(1000)).list.map((p) => p.id)).toEqual(['g:15']);
  });

  it('lets a position solved here rest, and brings a missed one back first', async () => {
    await db.games.add(game('g', [moment('g:15', { gap: 50 }), moment('g:17'), moment('g:19')]));
    const at = Date.now() - 3 * 864e5;
    await db.puzzleAttempts.bulkAdd([
      { puzzleId: 'g:15', mode: 'clock', solved: true, timeMs: 1, at },
      { puzzleId: 'g:19', mode: 'clock', solved: false, timeMs: 1, at },
    ]);
    pick.mockRejectedValue(new Error('offline'));
    expect((await loadClock(Date.now())).list.map((p) => p.id)).toEqual(['g:19', 'g:17']);
  });
});

describe('the stored clock', () => {
  beforeEach(() => db.settings.clear());
  it('is remembered, and a broken value counts as none', async () => {
    expect(await loadPace()).toEqual(PACE);
    await savePace({ ms: 20_000, run: 1, off: true });
    expect(await loadPace()).toEqual({ ms: 20_000, run: 1, off: true });
    await db.settings.put({ key: 'clockPace', value: { ms: 'x', run: 9 } });
    expect(await loadPace()).toEqual(PACE);
    await db.settings.put({ key: 'clockPace', value: { ms: 900_000, run: 0 } });
    expect((await loadPace()).ms).toBe(60_000);
  });
});
