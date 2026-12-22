import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { gameInsights } from '@/lib/analysis/insights';
import { TAGGED, TAGGED_STRONG, taggedFor } from '@/lib/analysis/tags';
import type { Analysis } from '@/lib/engine/uci';
import type { GameRow, MoveClass, MoveRow } from '@/lib/types';

type Opts = {
  userColor?: 'white' | 'black'; timeControl?: string; clocks?: number[];
  cls?: Record<number, [MoveClass, number, number]>; // ply -> [cls, winBefore, winAfter]
  lines?: Record<number, Partial<Analysis>>; // position index -> override
};

// Hand-built rows: every move 'good' at 50/50, engine lines = first legal move, terminal positions undefined.
function build(pgn: string, o: Opts = {}) {
  const c = new Chess();
  c.loadPgn(pgn);
  const hist = c.history({ verbose: true });
  const game: GameRow = {
    id: 'g', source: 'pgn', white: 'a', black: 'b', userColor: o.userColor ?? 'white', result: '*',
    timeControl: o.timeControl, date: 42, pgn, importedAt: 0, analysis: 'pending',
  };
  const moves: MoveRow[] = hist.map((h, i) => {
    const [cls, winBefore, winAfter] = o.cls?.[i + 1] ?? ['good', 50, 50];
    return { gameId: 'g', ply: i + 1, fen: h.before, san: h.san, uci: h.lan, clockMs: o.clocks?.[i],
      score: { cp: 0 }, winBefore, winAfter, cls };
  });
  const lines = [...hist.map((h) => h.before), hist.at(-1)!.after].map((fen, i): Analysis | undefined => {
    const p = new Chess(fen);
    if (p.isGameOver()) return undefined;
    const m = p.moves({ verbose: true })[0];
    return { bestUci: m.lan, score: { cp: 0 }, pv: [m.lan], ...o.lines?.[i] };
  });
  return { game, moves, lines };
}

describe('gameInsights', () => {
  it('only the user plies produce rows (black user: even plies)', () => {
    const { game, moves, lines } = build('1. e4 e5 2. Nf3 Nc6 3. Bc4', {
      userColor: 'black', cls: { 1: ['blunder', 50, 10], 2: ['blunder', 50, 10] },
    });
    const { mistakes, opportunities } = gameInsights(game, moves, lines);
    expect(opportunities.map((o) => o.ply)).toEqual([2, 4]);
    expect(opportunities.every((o) => o.ply % 2 === 0)).toBe(true);
    expect(opportunities[0]).toMatchObject({ gameId: 'g', date: 42, phase: 'opening', bad: true });
    expect(opportunities[1].bad).toBe(false);
    expect(mistakes.map((m) => m.id)).toEqual(['g:2']);
  });

  it('inaccuracies are errors only with the strong level\'s classes: tagged, counted, a mistake row', () => {
    const { game, moves, lines } = build('1. e4 e5 2. Ba6 bxa6', {
      cls: { 3: ['inaccuracy', 55, 43] }, lines: { 3: { bestUci: 'b7a6', pv: ['b7a6'] } },
    });
    const club = gameInsights(game, moves, lines);
    expect(club.mistakes).toEqual([]);
    expect(club.opportunities.find((o) => o.ply === 3)).toMatchObject({ bad: false, missed: [] });
    const strong = gameInsights(game, moves, lines, TAGGED_STRONG);
    expect(strong.mistakes).toMatchObject([{ id: 'g:3', cls: 'inaccuracy' }]);
    expect(strong.mistakes[0].tags).toContain('hung_piece');
    expect(strong.opportunities.find((o) => o.ply === 3)).toMatchObject({ bad: true });
    expect([taggedFor('strong'), taggedFor('club'), taggedFor('new')]).toEqual([TAGGED_STRONG, TAGGED, TAGGED]);
  });

  it('a blunder that hangs a piece is tagged hung_piece with winDrop', () => {
    const { game, moves, lines } = build('1. e4 e5 2. Ba6 bxa6', {
      cls: { 3: ['blunder', 55, 12] }, lines: { 3: { bestUci: 'b7a6', pv: ['b7a6'] } },
    });
    const { mistakes, opportunities } = gameInsights(game, moves, lines);
    expect(mistakes).toHaveLength(1);
    expect(mistakes[0]).toMatchObject({ id: 'g:3', ply: 3, playedUci: 'f1a6', phase: 'opening', cls: 'blunder' });
    expect(mistakes[0].tags).toContain('hung_piece');
    expect(mistakes[0].winDrop).toBe(55 - 12);
    expect(opportunities.find((o) => o.ply === 3)!.missed).toContain('hung_piece');
  });

  it('user mates on the last move: no throw, hung_piece available but not missed', () => {
    const { game, moves, lines } = build('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#', { cls: { 7: ['best', 90, 100] } });
    expect(lines.at(-1)).toBeUndefined();
    const last = gameInsights(game, moves, lines).opportunities.at(-1)!;
    expect(last.ply).toBe(7);
    expect(last.available).toContain('hung_piece');
    expect(last.missed).not.toContain('hung_piece');
  });

  it('PGN game without clocks: no spentMs, time_trouble never available', () => {
    const { game, moves, lines } = build('1. e4 e5 2. Nf3 Nc6 3. Bc4', { timeControl: '180+2' });
    const { opportunities } = gameInsights(game, moves, lines);
    expect(opportunities.every((o) => o.spentMs === undefined)).toBe(true);
    expect(opportunities.some((o) => o.available.includes('time_trouble'))).toBe(false);
  });

  it('clocks: spentMs = previous own clock - clock + increment; time trouble from the previous clock', () => {
    const { game, moves, lines } = build('1. e4 e5 2. Nf3 Nc6 3. Bc4', {
      timeControl: '180+2', clocks: [179_000, 178_000, 10_000, 170_000, 9_000],
    });
    const { opportunities } = gameInsights(game, moves, lines);
    expect(opportunities.map((o) => o.spentMs)).toEqual([3_000, 171_000, 3_000]);
    expect(opportunities.map((o) => o.available.includes('time_trouble'))).toEqual([false, false, true]);
  });

  it('daily game (no initial clock): spentMs stays undefined even with clocks', () => {
    const { game, moves, lines } = build('1. e4 e5 2. Nf3 Nc6 3. Bc4', {
      timeControl: '1/259200', clocks: [259_000, 259_000, 200_000, 259_000, 250_000],
    });
    expect(gameInsights(game, moves, lines).opportunities.every((o) => o.spentMs === undefined)).toBe(true);
  });

  it('endgame rows carry the endgame type', () => {
    const { game, moves, lines } = build('[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/R3K3 w - - 0 40"]\n\n40. Ra8+');
    expect(gameInsights(game, moves, lines).opportunities[0]).toMatchObject({ phase: 'endgame', endgame: 'rook' });
  });
});
