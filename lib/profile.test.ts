import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { db } from '@/lib/db';
import { analyseGame, saveResults } from '@/lib/analysis/queue';
import { avgSpentMs, computeRates, confidence, endgameRates, phaseRates, weekStart } from '@/lib/profile';
import { judgement } from '@/lib/rates';
import type { Analysis } from '@/lib/engine/uci';
import type { GameRow, OpportunityRow } from '@/lib/types';

beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); });

const row = (o: Partial<OpportunityRow>): OpportunityRow => ({
  gameId: 'g', ply: 1, date: 0, phase: 'middlegame', bad: false, available: [], missed: [], ...o,
});

describe('weekStart', () => {
  it('returns the local Monday', () => {
    expect(weekStart(new Date(2026, 10, 12, 15).getTime())).toBe('2026-11-09');
    expect(weekStart(new Date(2026, 10, 15, 23).getTime())).toBe('2026-11-09');
    expect(weekStart(new Date(2026, 10, 16, 0, 30).getTime())).toBe('2026-11-16');
  });
});

describe('judgement', () => {
  it('counts errors no tactical or positional tag explains, of all errors and per game', () => {
    const r = judgement([
      row({ gameId: 'a', bad: true, missed: ['defence'] }), row({ gameId: 'a', ply: 3, bad: true, missed: ['pawn_break'] }),
      row({ gameId: 'b', bad: true }), row({ gameId: 'b', ply: 3, bad: true }), row({ gameId: 'c' }),
    ]);
    expect(r.errors).toEqual({ missed: 3, available: 4 });
    expect(r.games).toEqual({ missed: 2, available: 3 });
  });
});

describe('confidence', () => {
  it('uses ruling 8 thresholds', () => {
    expect(confidence(9)).toBe('not enough data');
    expect(confidence(10)).toBe('likely');
    expect(confidence(29)).toBe('likely');
    expect(confidence(30)).toBe('clear');
  });
});

describe('rates', () => {
  const rows = [
    row({ available: ['missed_fork', 'missed_pin'], missed: ['missed_fork'], bad: true, phase: 'opening', spentMs: 1000 }),
    row({ available: ['missed_fork'], phase: 'endgame', endgame: 'rook', spentMs: 3000 }),
    row({ available: ['missed_pin'], missed: ['missed_pin'], bad: true, phase: 'endgame', endgame: 'pawn' }),
  ];
  it('computeRates counts per tag with zeros for absent tags', () => {
    const r = computeRates(rows);
    expect(r.missed_fork).toEqual({ missed: 1, available: 2 });
    expect(r.missed_pin).toEqual({ missed: 1, available: 2 });
    expect(r.back_rank).toEqual({ missed: 0, available: 0 });
  });
  it('phase and endgame rates include every key', () => {
    expect(phaseRates(rows)).toEqual({
      opening: { missed: 1, available: 1 }, middlegame: { missed: 0, available: 0 }, endgame: { missed: 1, available: 2 },
    });
    expect(endgameRates(rows)).toEqual({
      pawn: { missed: 1, available: 1 }, rook: { missed: 0, available: 1 },
      minor: { missed: 0, available: 0 }, queen: { missed: 0, available: 0 },
    });
  });
  it('avgSpentMs ignores rows without spentMs', () => {
    expect(avgSpentMs(rows)).toEqual({ opening: 1000, middlegame: undefined, endgame: 3000 });
  });
});

describe('re-analysis', () => {
  it('leaves opportunities and the week snapshot unchanged', async () => {
    const date = new Date(2026, 10, 12, 15).getTime();
    const game: GameRow = {
      id: 'x', source: 'pgn', white: 'a', black: 'b', userColor: 'white', result: '*', date,
      pgn: '1. f3 e5 2. g4 Qh4#', importedAt: 0, analysis: 'pending',
    };
    await db.games.put(game);
    const engine = {
      analyse: async (fen: string): Promise<Analysis> => {
        const m = new Chess(fen).moves({ verbose: true })[0];
        const uci = m.from + m.to + (m.promotion ?? '');
        return { bestUci: uci, score: { cp: 20 }, pv: [uci] };
      },
    };
    const { moves, lines } = await analyseGame(game, engine);
    await saveResults(game, moves, lines);
    const n1 = await db.opportunities.where('gameId').equals('x').count();
    const s1 = await db.snapshots.get('2026-11-09');
    await saveResults(game, moves, lines);
    expect(n1).toBeGreaterThan(0);
    expect(s1).toBeDefined();
    expect(await db.opportunities.where('gameId').equals('x').count()).toBe(n1);
    expect(await db.snapshots.get('2026-11-09')).toEqual(s1);
  });
});

it('stored weekly snapshots count per game', async () => {
  const { updateSnapshot } = await import('./profile');
  const mon = new Date(2026, 9, 12).getTime();
  // one game, five hung-piece chances, missed twice: one game with a chance, missed
  const rows = Array.from({ length: 5 }, (_, ply) => ({ gameId: 'one', ply, date: mon + ply, phase: 'middlegame', bad: ply < 2,
    available: ['hung_piece'], missed: ply < 2 ? ['hung_piece'] : [] }) as never);
  await db.opportunities.bulkPut(rows);
  await updateSnapshot('2026-10-12');
  expect((await db.snapshots.get('2026-10-12'))?.rates.hung_piece).toEqual({ missed: 1, available: 1 });
});
