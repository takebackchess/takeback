import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { lichessToGame } from '@/lib/import/map';
import { analyseGame } from '@/lib/analysis/queue';
import { annotatedPgn, annotatedPgns, pgnFileName } from '@/lib/pgn/export';
import type { Analysis } from '@/lib/engine/uci';
import type { GameRow, MoveRow } from '@/lib/types';

const game = readFileSync('e2e/fixtures/lichess-games.ndjson', 'utf8').split(/\r?\n/).filter(Boolean)
  .map((l) => lichessToGame(JSON.parse(l), 'drnykterstein', 0))[0];

// Engine alternates between wildly different scores so some moves classify as blunders.
let k = 0;
const engine = {
  newGame() {}, terminate() {},
  async analyse(fen: string): Promise<Analysis> {
    const m = new Chess(fen).moves({ verbose: true })[0];
    return { bestUci: m.from + m.to + (m.promotion ?? ''), score: { cp: k++ % 2 ? -400 : 300 }, pv: [m.from + m.to] };
  },
};

describe('annotatedPgn', () => {
  it('writes your notes first in the move comment, with no } to break it', async () => {
    const { moves } = await analyseGame(game, engine);
    const out = annotatedPgn(game, moves, { 1: 'planned d4 }next [%eval 9]', 2: 'surprised ' + 'word '.repeat(40) });
    expect(out).toContain('{ planned d4 )next [ %eval 9]');
    expect(Math.max(...out.split('\n').map((l) => l.length))).toBeLessThanOrEqual(80);
    expect(out).toContain('{ surprised');
    const c = new Chess();
    c.loadPgn(out);
    expect(c.history()).toHaveLength(moves.length);
  });

  it('carries no invisible direction marks from a note', async () => {
    const { moves } = await analyseGame(game, engine);
    const out = annotatedPgn(game, moves, { 1: String.fromCharCode(0x2068) + 'תכננתי d4' + String.fromCharCode(0x200e, 0x2069) });
    expect(out).toContain('{ תכננתי d4');
    expect(out).not.toMatch(/\p{Bidi_Control}/u);
  });

  it('reloads in chess.js with the original moves and carries annotations', async () => {
    const { moves } = await analyseGame(game, engine);
    const out = annotatedPgn(game, moves);
    const c = new Chess();
    c.loadPgn(out);
    const o = new Chess();
    o.loadPgn(game.pgn);
    expect(c.history()).toEqual(o.history());
    expect(c.history()).toHaveLength(91);
    expect(c.getHeaders().Annotator).toBe('Takeback');
    expect(out).toContain('$4');
    expect(out).toContain('[%eval');
    expect(out).toContain('[%clk 0:03:00]');
    expect(out).toMatch(/\( \d+\.\.\. /);
    expect(out).toMatch(/\(-\d+% win\)/);
    expect(out).not.toContain('−');
    expect(out.split('\n').every((l) => l.startsWith('[') || l.length <= 80)).toBe(true);
    expect(annotatedPgns([{ game, moves }, { game, moves }])).toContain('\n\n[Event');
  });

  it('file names', () => {
    expect(pgnFileName('lichess:HqjDTU4A')).toBe('takeback-HqjDTU4A.pgn');
    expect(pgnFileName('pgn:a b/c')).toBe('takeback-a_b_c.pgn');
  });
});

describe('annotatedPgn hand-built rows', () => {
  const mk = (sans: string[], over: Record<number, Partial<MoveRow>> = {}): MoveRow[] => {
    const c = new Chess();
    return sans.map((san, i) => {
      const fen = c.fen();
      const mv = c.move(san);
      return { gameId: 'g', ply: i + 1, fen, san, uci: mv.from + mv.to, ...over[i + 1] };
    });
  };
  const g = (pgn: string): GameRow => ({ id: 'pgn:x', source: 'pgn', white: 'a', black: 'b', userColor: 'white', result: '*', date: 0, pgn, importedAt: 0, analysis: 'done' });
  const SANS = ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7'];
  const PGN = `[Event "x"]\n[Result "1-0"]\n\n1. ${'e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7'} 1-0`;

  it('mate eval, absent score/clock, zero moves', () => {
    const m = mk(SANS, { 1: { score: { mate: -3 } } });
    const out = annotatedPgn(g(PGN), m);
    expect(out).toContain('[%eval #-3]');
    expect(out).toContain('2. Nf3 Nc6'); // no comments on later plies
    expect(out.match(/\[%/g)).toHaveLength(1);
    const z = annotatedPgn(g(PGN), []);
    expect(z).toContain('[Annotator "Takeback"]\n\n1-0\n');
    expect(z).not.toMatch(/^1\./m);
  });

  it('checkmate sentinel (cp +-10000) emits no eval', () => {
    const out = annotatedPgn(g(PGN), mk(SANS, { 1: { score: { cp: 10000 } }, 2: { score: { cp: -10000 } }, 3: { score: { cp: 25 } } }));
    expect(out.match(/\[%eval [^\]]*\]/g)).toEqual(['[%eval 0.25]']);
  });

  it('black mistake: variation numbering, ASCII minus', () => {
    const m = mk(SANS, { 10: { cls: 'mistake', winBefore: 60, winAfter: 36, bestLine: ['O-O', 'Nf6', 'd3'] } });
    const row = { ...m[9], bestLine: ['Nxe4', 'd4', 'exd4'] };
    const out = annotatedPgn(g(PGN), [...m.slice(0, 9), row]);
    expect(out.replace(/\s+/g, ' ')).toContain('Be7 $2 { Mistake (-24% win). Best was Nxe4. } ( 5... Nxe4 6. d4 exd4 )');
    expect(out).not.toContain('−');
  });

  it('white variation is followed by black move number', () => {
    const m = mk(SANS, { 1: { cls: 'blunder', winBefore: 50, winAfter: 10, bestLine: ['d4'] } });
    expect(annotatedPgn(g(PGN), m).replace(/\s+/g, ' ')).toContain('( 1. d4 ) 1... e5 2. Nf3');
  });

  it('Annotator is replaced, Result header drives the token', () => {
    const out = annotatedPgn({ ...g(PGN.replace('[Result "1-0"]', '[Annotator "lichess.org"]\n[Result "1-0"]')), result: '*' }, mk(SANS));
    expect(out).toContain('[Annotator "Takeback"]');
    expect(out).not.toContain('lichess.org');
    expect(out).toMatch(/1-0\n$/);
  });
});
