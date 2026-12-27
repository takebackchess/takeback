import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { newGame, type GameState } from '@/lib/play/game';
import type { MistakeRow, MoveRow } from '@/lib/types';
import type { Tag } from '@/lib/analysis/tags';
import { cpFromWin, drillOver, finalCp, goalFor, holdFrom, listPlayouts, loadResults, passed, recordResult, selectPlayouts, MAX_MOVES } from './playout';

const FEN = '8/5k2/8/3K4/3P4/8/8/8 w - - 0 50';
const m = (id: string, tags: Tag[], winDrop: number, fen = FEN): MistakeRow =>
  ({ id, gameId: 'g', ply: 99, fen, playedUci: 'd5c5', tags, winDrop, phase: 'endgame', cls: 'mistake' });

describe('goalFor', () => {
  it('converts from a clearly better start, holds from a level or worse one, skips lost ones', () => {
    expect(cpFromWin(50)).toBe(0);
    expect(goalFor(90)).toEqual({ kind: 'convert', cp: 400 });
    expect(goalFor(55)).toEqual({ kind: 'hold', cp: -50 });
    expect(goalFor(50)).toEqual({ kind: 'hold', cp: -100 });
    expect(goalFor(30)?.kind).toBe('hold');
    expect(goalFor(30)!.cp).toBeLessThan(cpFromWin(30)); // never asks for more than you started with
    expect(goalFor(10)).toBeNull();
  });

  it('asks you to keep all but a pawn: from +5 keep +4, from +2 stay above +1', () => {
    const win = (cp: number) => 100 / (1 + Math.exp(-0.00368208 * cp));
    expect(goalFor(win(500))).toEqual({ kind: 'convert', cp: 400 });
    expect(goalFor(win(900))).toEqual({ kind: 'convert', cp: 400 }); // capped
    expect(goalFor(win(260))).toEqual({ kind: 'convert', cp: 160 });
    expect(goalFor(win(250))).toEqual({ kind: 'convert', cp: 150 });
    expect(goalFor(win(200))).toEqual({ kind: 'hold', cp: 100 });
  });
});

describe('selectPlayouts', () => {
  it('keeps technique slips, biggest drop first, one per position', () => {
    const rows = [m('a', ['hung_piece'], 40), m('b', ['conversion'], 20), m('c', ['endgame_technique'], 30), m('d', ['defence'], 50, FEN.replace('0 50', '3 60'))];
    const win = new Map([['a', 90], ['b', 90], ['c', 60], ['d', 5]]);
    expect(selectPlayouts(rows, win).map((p) => [p.id, p.goal.kind])).toEqual([['c', 'hold']]);
    win.set('d', 50);
    // d has the same position as c (move counters aside) and the bigger drop
    expect(selectPlayouts(rows, win).map((p) => p.id)).toEqual(['d']);
    expect(selectPlayouts([m('b', ['conversion'], 20)], new Map([['b', 90]]))[0]).toMatchObject({ side: 'w', goal: { kind: 'convert' } });
    expect(selectPlayouts([m('b', ['conversion'], 20)], new Map())).toEqual([]);
  });
});

describe('pass/fail', () => {
  const s = (o: Partial<GameState>): GameState => ({ ...newGame(FEN), ...o });
  it('reads the end from your side', () => {
    expect(finalCp(s({}), 'w', { cp: 180 })).toBe(180);
    expect(finalCp(s({}), 'b', { cp: 180 })).toBe(-180);
    expect(finalCp(s({}), 'b', { mate: -3 })).toBe(10_000);
    expect(finalCp(s({ status: 'draw' }), 'w')).toBe(0);
    expect(finalCp(s({ status: 'checkmate', winner: 'b' }), 'w')).toBe(-10_000);
    expect(finalCp(s({ status: 'resigned', winner: 'b' }), 'w')).toBe(-10_000);
    expect(finalCp(s({}), 'w')).toBeNull();
  });
  it('judges against the goal', () => {
    expect(passed({ kind: 'convert', cp: 150 }, 150)).toBe(true);
    expect(passed({ kind: 'convert', cp: 150 }, 0)).toBe(false); // a draw is not a conversion
    expect(passed({ kind: 'hold', cp: -100 }, 0)).toBe(true);
    expect(passed({ kind: 'hold', cp: -100 }, -100)).toBe(false);
  });
  it('ends after your last move and the reply', () => {
    expect(drillOver(s({ moves: Array(MAX_MOVES * 2 - 1).fill('Kc5') }))).toBe(false);
    expect(drillOver(s({ moves: Array(MAX_MOVES * 2).fill('Kc5') }))).toBe(true);
    expect(drillOver(s({ status: 'stalemate' }))).toBe(true);
    expect(drillOver(s({ moves: Array(MAX_MOVES * 2).fill('Kc5') }), MAX_MOVES + 3)).toBe(false);
    expect(holdFrom(35)).toEqual({ kind: 'hold', cp: -100 });
  });
});

describe('the list', () => {
  beforeEach(() => Promise.all(db.tables.map((t) => t.clear())));
  it('puts due positions first, then the ones never tried, then the ones played today even when due again (207)', async () => {
    const now = new Date(2026, 10, 13, 15).getTime(), fen = (k: number) => `8/5k2/8/3K4/3P4/8/${k}P${7 - k}/8 w - - 0 50`;
    const rows = ['today', 'new', 'old'].map((id, i) => ({ ...m(id, ['conversion'], 50 - i, fen(i + 1)), gameId: id }));
    await db.mistakes.bulkAdd(rows);
    await db.moves.bulkAdd(rows.map((r) => ({ gameId: r.gameId, ply: r.ply, winBefore: 90 }) as MoveRow));
    await recordResult('old', false, now - 3 * 864e5);
    const card = await recordResult('today', true, now - 11 * 60_000);
    expect(card.due).toBeLessThan(now); // back after 10 minutes
    expect((await listPlayouts(now)).map((p) => p.id)).toEqual(['old', 'new', 'today']);
  });
});

describe('results', () => {
  beforeEach(() => db.settings.clear());
  it('schedules a pass later than a fail, one settings row per result so sync can merge them', async () => {
    const now = 1_800_000_000_000;
    const pass = await recordResult('x', true, now);
    const fail = await recordResult('y', false, now);
    expect(pass.due).toBeGreaterThan(fail.due);
    expect(Object.keys(await loadResults())).toEqual(['x', 'y']);
    expect((await db.settings.get('playout:x'))?.value).toEqual(pass);
    await db.settings.put({ key: 'playout:bad', value: 1 }); // not a card: ignored
    expect(Object.keys(await loadResults())).toEqual(['x', 'y']);
  });
});
